import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as ce from 'aws-cdk-lib/aws-ce';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import * as codepipeline from 'aws-cdk-lib/aws-codepipeline';
import * as actions from 'aws-cdk-lib/aws-codepipeline-actions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as efs from 'aws-cdk-lib/aws-efs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import type * as route53 from 'aws-cdk-lib/aws-route53';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as cr from 'aws-cdk-lib/custom-resources';
import type { Construct } from 'constructs';
import { DEVICE_KINDS, GAME_IDS, GAME_NAMES, SLOTS } from '@tank/shared';
import { PIPELINE, REFRESH } from '../../deploy/pipeline';
import { FrontDoor } from './edge';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Canonical's current Ubuntu 24.04 image for ARM (Graviton) machines. */
export const UBUNTU_AMI_PARAMETER = '/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id';
/**
 * The boxes' minute counts and health, and the site check, go here (METRICS_NAMESPACE in
 * packages/server/src/metrics.ts). New from 2026-12-07, so the dashboard starts afresh: CloudWatch
 * can't delete old numbers, which age out of the old namespace instead.
 */
export const METRICS_NAMESPACE = 'GamesDrawer2';
/** Where they went before; a box still running an older release sends there until it's replaced. */
export const OLD_METRICS_NAMESPACE = 'GamesDrawer';
/** The problem feed's log group (PROBLEM_LOG_GROUP in packages/server/src/problems.ts), kept 30 days. */
export const PROBLEM_LOG_GROUP = 'games-drawer-problems';
/** Relay slots coturn hands out at once (its total-quota). */
export const RELAY_SLOTS = Number(/^total-quota=(\d+)/m.exec(fs.readFileSync(path.join(repoRoot, 'deploy', 'turnserver.conf'), 'utf8'))?.[1] ?? 60);
/** The game server's memory limit in MB (MemoryMax in deploy/games-drawer@.service): systemd stops it there. */
export const SERVER_MEMORY_MAX_MB = Number(/^MemoryMax=(\d+)M$/m.exec(fs.readFileSync(path.join(repoRoot, 'deploy', 'games-drawer@.service'), 'utf8'))?.[1] ?? NaN);
/** The launch template the fleet tool starts boxes from (LAUNCH_TEMPLATE in GitHub). */
export const LAUNCH_TEMPLATE_NAME = 'games-drawer-box';

export interface GamesDrawerProps extends cdk.StackProps {
  /** The site's domain, and its DNS zone (the GamesDrawerDns stack, edge.ts). */
  domain: string;
  zone: route53.IHostedZone;
  /** Where budget alerts go. Passed in at deploy time, never committed (the repo is public). */
  alertEmail: string;
  /** owner/name of the GitHub repository whose pushes to main go through the pipeline. */
  githubRepo: string;
  /** The link to GitHub the pipeline reads the repo through, and the role of its two deploy steps (both the GamesDrawerGitHub stack, github.ts). */
  githubConnectionArn: string;
  deployRoleArn: string;
  /** Email alerts at 50% and 80% of this, and when the month is forecast to go over. */
  monthlyBudgetUsd: number;
  /** At this much actual spend in a month, AWS stops every game server box by itself. */
  killSwitchUsd: number;
  instanceType?: string;
  /**
   * What players come in through. cloudfront: CloudFront (edge.ts), with HTTPS there. direct:
   * the domain's own DNS records point at the boxes (deploys move them) and Caddy on each box
   * does HTTPS; for while CloudFront isn't available to the account (deploy/README.md).
   */
  frontDoor: 'cloudfront' | 'direct';
  /** Pin the machine image (see infra/README.md); otherwise each stack update takes Ubuntu's latest for the boxes launched after it. */
  amiId?: string;
  /** Extra cost-spike alerts. New AWS accounts usually have AWS's own default monitor already. */
  anomalyAlerts?: boolean;
}

/**
 * Where the game servers run: disposable boxes, launched one per deploy from a launch template
 * (the old box finishes its games and shuts itself down; deploy/README.md), and what outlives
 * them: the shared disk for Jigsaw saves and logs (EFS), release bundles (S3), secrets
 * (Parameter Store, made by the first box). Plus the pipeline (CodePipeline and CodeBuild, inside
 * the account: each push to main is tested and put on staging, and goes live once approved), the
 * spending guardrails, and the front door (CloudFront and its certificate, edge.ts).
 *
 * Deliberately no load balancer or NAT gateway: either costs more than the server. The only
 * Lambda functions are the kill switch, the every-minute site check, and two that run at deploy
 * time (a lookup, and the certificate); all are free at this use. And the site's numbers: the
 * CloudWatch dashboard, the email alerts, and the problem feed's log group.
 */
export class GamesDrawerStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: GamesDrawerProps) {
    super(scope, id, props);
    cdk.Tags.of(this).add('project', 'games-drawer');

    // ------------------------------------------------------------ network
    // One public subnet, no NAT gateway (that alone would cost more than the server).
    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 1,
      natGateways: 0,
      subnetConfiguration: [{ name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 }],
      restrictDefaultSecurityGroup: false,
    });
    const subnet = vpc.publicSubnets[0];

    // The voice relay is reached directly; boxes also pass requests to each other on port 8080.
    const boxFirewall = new ec2.SecurityGroup(this, 'Firewall', { vpc, description: 'Games Drawer boxes: voice relay, and each other', allowAllOutbound: true });
    boxFirewall.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(3478), 'Voice relay (TURN over TCP)');
    boxFirewall.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.udp(3478), 'Voice relay (TURN over UDP)');
    boxFirewall.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.udpRange(49152, 49352), 'Relayed voice audio');
    boxFirewall.addIngressRule(boxFirewall, ec2.Port.tcp(8080), 'Another box passing on a request for one of its tables');
    // No SSH: shell access and deploys go through AWS Systems Manager.

    // Web traffic. (Its own group, the same either way, so switching front doors only changes its rules.)
    const webFirewall = new ec2.SecurityGroup(this, 'WebFirewall', { vpc, description: 'Games Drawer boxes: web traffic', allowAllOutbound: false });
    if (props.frontDoor === 'cloudfront') {
      // Only from CloudFront. AWS keeps a list of CloudFront's addresses; this looks up its id in
      // this region when the stack deploys. (It counts as 55 rules, hence a group of its own.)
      const cloudFrontList = new cr.AwsCustomResource(this, 'CloudFrontAddresses', {
        onUpdate: {
          service: 'EC2',
          action: 'describeManagedPrefixLists',
          parameters: { Filters: [{ Name: 'prefix-list-name', Values: ['com.amazonaws.global.cloudfront.origin-facing'] }] },
          physicalResourceId: cr.PhysicalResourceId.of('cloudfront-origin-facing'),
          outputPaths: ['PrefixLists.0.PrefixListId'],
        },
        policy: cr.AwsCustomResourcePolicy.fromStatements([new iam.PolicyStatement({ actions: ['ec2:DescribeManagedPrefixLists'], resources: ['*'] })]),
        installLatestAwsSdk: false,
      });
      webFirewall.addIngressRule(ec2.Peer.prefixList(cloudFrontList.getResponseField('PrefixLists.0.PrefixListId')), ec2.Port.tcp(80), 'CloudFront (HTTPS ends there)');
    } else {
      // Straight from players: Caddy on the box does HTTPS (and gets its certificates over port 80).
      webFirewall.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'HTTP (certificate checks, and the redirect to HTTPS)');
      webFirewall.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS and game connections');
      webFirewall.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.udp(443), 'HTTP/3');
    }

    // ------------------------------------------------------------ what outlives a box
    // Release bundles expire 60 days after upload (going live uploads the bundle again). The live
    // release's deploy tools, for the nightly refresh, are kept (one file, replaced each go-live).
    const releases = new s3.Bucket(this, 'Releases', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [{ prefix: 'releases/', expiration: cdk.Duration.days(60) }],
    });

    // Jigsaw saves and logs, shared by every box (mounted at /mnt/games-drawer by deploy/setup.sh).
    // A few megabytes: pennies a month. Reached over NFS from the boxes only (the firewall), so
    // it doesn't use EFS's IAM sign-in, which plain NFS clients can't do.
    const sharedDisk = new efs.FileSystem(this, 'SharedDisk', {
      vpc,
      vpcSubnets: { subnets: [subnet] },
      encrypted: true,
      performanceMode: efs.PerformanceMode.GENERAL_PURPOSE,
      throughputMode: efs.ThroughputMode.ELASTIC,
      allowAnonymousAccess: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    sharedDisk.connections.allowDefaultPortFrom(boxFirewall, 'Game server boxes');

    // ------------------------------------------------------------ the boxes
    const role = new iam.Role(this, 'ServerRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore')],
    });
    releases.grantRead(role, 'releases/*');
    const param = (name: string) => `arn:${this.partition}:ssm:${this.region}:${this.account}:parameter/games-drawer/${name}`;
    // The admin page's password hash, which you put in Parameter Store yourself (CloudFormation
    // can't create encrypted parameters, and the hash must stay out of the public repo), and the
    // boxes' shared secrets, which the first box makes.
    role.addToPolicy(new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [param('admin-password-hash'), param('secrets')] }));
    // Making the secrets, never replacing them.
    role.addToPolicy(new iam.PolicyStatement({ actions: ['ssm:PutParameter'], resources: [param('secrets')], conditions: { StringEquals: { 'ssm:Overwrite': 'false' } } }));
    // The automatic check for photos people add to a jigsaw (Rekognition's moderation labels; the
    // photo goes in the request, nothing is stored in S3). The action has no resource to name.
    role.addToPolicy(new iam.PolicyStatement({ actions: ['rekognition:DetectModerationLabels'], resources: ['*'] }));
    // The minute counts and the box's health (packages/server/src/metrics.ts): numbers, into the
    // site's own namespaces only (the old one too, for a box on an older release until it's replaced).
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['cloudwatch:PutMetricData'],
        resources: ['*'],
        conditions: { StringEquals: { 'cloudwatch:namespace': [OLD_METRICS_NAMESPACE, METRICS_NAMESPACE] } },
      }),
    );
    // The problem feed (packages/server/src/problems.ts): lines into its own log group, kept 30 days.
    const problemLog = new logs.LogGroup(this, 'ProblemFeed', { logGroupName: PROBLEM_LOG_GROUP, retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY });
    problemLog.grantWrite(role);
    const profile = new iam.CfnInstanceProfile(this, 'ServerProfile', { roles: [role.roleName] });

    const userData = ec2.UserData.forLinux();
    userData.addCommands(...bootScript({ domain: props.domain, bucket: releases.bucketName, region: this.region, fileSystem: sharedDisk.fileSystemId, frontDoor: props.frontDoor }));
    const image = (props.amiId ? ec2.MachineImage.genericLinux({ [this.region]: props.amiId }) : ec2.MachineImage.fromSsmParameter(UBUNTU_AMI_PARAMETER)).getImage(this);
    const projectTag = [{ key: 'project', value: 'games-drawer' }];
    const template = new ec2.CfnLaunchTemplate(this, 'Box', {
      launchTemplateName: LAUNCH_TEMPLATE_NAME,
      launchTemplateData: {
        imageId: image.imageId,
        instanceType: props.instanceType ?? 't4g.micro',
        iamInstanceProfile: { arn: profile.attrArn },
        userData: cdk.Fn.base64(userData.render()),
        // The box reads its slot and release from its own tags.
        metadataOptions: { httpTokens: 'required', httpEndpoint: 'enabled', instanceMetadataTags: 'enabled' },
        // A retired box powers itself off once its games are done; AWS then removes it.
        instanceInitiatedShutdownBehavior: 'terminate',
        // Burstable machines can bill extra for sustained CPU in "unlimited" mode; standard can't.
        creditSpecification: { cpuCredits: 'standard' },
        blockDeviceMappings: [{ deviceName: '/dev/sda1', ebs: { volumeSize: 12, volumeType: 'gp3', encrypted: true, deleteOnTermination: true } }],
        networkInterfaces: [
          { deviceIndex: 0, subnetId: subnet.subnetId, groups: [boxFirewall.securityGroupId, webFirewall.securityGroupId], associatePublicIpAddress: true, deleteOnTermination: true },
        ],
        tagSpecifications: [
          { resourceType: 'instance', tags: projectTag },
          { resourceType: 'volume', tags: projectTag },
        ],
      },
    });

    // ------------------------------------------------------------ deploys, run by the account itself
    // The pipeline (deploy/README.md): each push to main gets every test, then goes to staging; a
    // person approves it before it goes live. Each stage does one release at a time, and a push
    // during one waits its turn (if several do, only the newest goes on). It reads the repo through
    // the GitHub connection, which you approve once; GitHub never signs in to AWS, and nothing
    // secret is stored anywhere. (The account's organization doesn't allow GitHub sign-in links
    // anyway.)
    //
    // The tests run with a role of their own that can't deploy. Staging and going live share the
    // deploy role, which comes from the GitHub stack; this adds the permissions to deploy. So the
    // approval is a guard against mistakes, not against whoever can push to main.
    const deployRole = iam.Role.fromRoleArn(this, 'DeployRole', props.deployRoleArn, { mutable: true });
    const buildLogs = new logs.LogGroup(this, 'DeployLogs', { retention: logs.RetentionDays.THREE_MONTHS, removalPolicy: cdk.RemovalPolicy.DESTROY });
    // No limit on builds at once: CodeBuild refuses a build over it rather than queueing it. The
    // pipeline's stages do the taking of turns.
    const step = (id: string, name: string, spec: string, minutes: number, role?: iam.IRole, env: Record<string, string> = {}, computeType = codebuild.ComputeType.SMALL) =>
      new codebuild.PipelineProject(this, id, {
        projectName: `games-drawer-${name}`,
        description: `Games Drawer pipeline: ${name} (deploy/README.md)`,
        role,
        buildSpec: codebuild.BuildSpec.fromSourceFilename(`deploy/${spec}`),
        // Ubuntu, on the small machine unless a step says so: the one CodeBuild's free monthly minutes cover.
        environment: { buildImage: codebuild.LinuxBuildImage.STANDARD_7_0, computeType },
        environmentVariables: Object.fromEntries(Object.entries(env).map(([k, value]) => [k, { value }])),
        timeout: cdk.Duration.minutes(minutes),
        logging: { cloudWatch: { logGroup: buildLogs } },
      });
    const deployEnv = { SITE_DOMAIN: props.domain, LAUNCH_TEMPLATE: LAUNCH_TEMPLATE_NAME, RELEASE_BUCKET: releases.bucketName, FRONT_DOOR: props.frontDoor };
    // Four cores, not two: it plays twice as many browser tests at once (buildspec.yml), at twice the
    // price a minute for half the minutes (10 and 20: 2026-12-28).
    const testProject = step('TestProject', 'test', 'buildspec.yml', 45, undefined, {}, codebuild.ComputeType.MEDIUM);
    // Long enough to wait out a release going live (pipeline.ts), then deploy.
    const stagingProject = step('StagingProject', 'staging', 'buildspec.staging.yml', 100, deployRole, deployEnv);
    const goLiveProject = step('GoLiveProject', 'go-live', 'buildspec.go-live.yml', 60, deployRole, { ...deployEnv, CANARY_PERCENT: '10', CANARY_MINUTES: '10' });

    // What the stages hand each other. Not the releases bucket: the Test step writes here, and
    // mustn't be able to write what the boxes run.
    const handOver = new s3.Bucket(this, 'PipelineFiles', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [{ expiration: cdk.Duration.days(60) }],
    });
    const [owner, repo] = props.githubRepo.split('/');
    const source = new codepipeline.Artifact('Source');
    const tested = new codepipeline.Artifact('Release');
    const fromGitHub = new actions.CodeStarConnectionsSourceAction({
      actionName: 'GitHub',
      // Not "Source": CodePipeline refuses a namespace named like an output artifact.
      variablesNamespace: 'SourceVariables',
      connectionArn: props.githubConnectionArn,
      owner,
      repo,
      branch: 'main',
      triggerOnPush: true,
      output: source,
    });
    const deployStep = (actionName: string, project: codebuild.IProject, runOrder?: number) =>
      new actions.CodeBuildAction({
        actionName,
        runOrder,
        project,
        input: source,
        extraInputs: [tested],
        environmentVariables: { COMMIT: { value: fromGitHub.variables.commitId } },
      });
    const pipeline = new codepipeline.Pipeline(this, 'Pipeline', {
      pipelineName: PIPELINE.name,
      pipelineType: codepipeline.PipelineType.V2,
      executionMode: codepipeline.ExecutionMode.SUPERSEDED,
      artifactBucket: handOver,
      crossAccountKeys: false,
      usePipelineRoleForActions: true,
      stages: [
        { stageName: 'Source', actions: [fromGitHub] },
        { stageName: 'Test', actions: [new actions.CodeBuildAction({ actionName: 'EveryTest', project: testProject, input: source, outputs: [tested] })] },
        { stageName: PIPELINE.staging, actions: [deployStep('DeployToStaging', stagingProject)] },
        {
          // One stage, so nothing else can be going live between the approval and the deploy.
          stageName: PIPELINE.production,
          actions: [
            new actions.ManualApprovalAction({
              actionName: PIPELINE.approve,
              runOrder: 1,
              externalEntityLink: `https://staging.${props.domain}`,
              additionalInformation: `Approve to put commit ${fromGitHub.variables.commitId} live: it's what is on staging. A newer push closes this and asks again.`,
              timeout: cdk.Duration.days(30),
            }),
            deployStep('GoLive', goLiveProject, 2),
          ],
        },
      ],
    });
    // As in github.ts, under both of the connection service's names (CDK grants only the older).
    pipeline.addToRolePolicy(new iam.PolicyStatement({ actions: ['codeconnections:UseConnection'], resources: [props.githubConnectionArn] }));
    // Staging sees what Production is doing, and closes the approval request of a release it
    // replaces. (The ARN is spelled out: the pipeline itself depends on this role's policy.)
    const pipelineArn = `arn:${this.partition}:codepipeline:${this.region}:${this.account}:${PIPELINE.name}`;
    deployRole.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['codepipeline:GetPipelineState'], resources: [pipelineArn] }));
    deployRole.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['codepipeline:PutApprovalResult'], resources: [`${pipelineArn}/${PIPELINE.production}/${PIPELINE.approve}`] }));
    releases.grantPut(deployRole, 'releases/*');
    // Going live leaves the release's deploy tools for the nightly refresh (below).
    releases.grantPut(deployRole, REFRESH.toolsKey);
    const ec2Arn = (what: string) => `arn:${this.partition}:ec2:${this.region}:${this.account}:${what}`;
    const ours = { StringEquals: { 'aws:ResourceTag/project': 'games-drawer' } };
    // The names deploys point at a box (fleet.ts frontNames and stagingNames): the origin record,
    // and with no CloudFront the site's own names and staging. Nothing else in the zone.
    const boxNames = props.frontDoor === 'direct' ? [`origin.${props.domain}`, props.domain, `www.${props.domain}`, `staging.${props.domain}`] : [`origin.${props.domain}`];
    /**
     * What running the fleet tool takes (deploy/fleet.ts): launch boxes from our template, tell our
     * boxes what to do through Systems Manager, end only our own, and point those names at a box.
     * The deploy steps have it, and so does the nightly refresh (below).
     */
    const runTheFleet = (who: iam.IRole) => {
      // Launch boxes from our template, tagged as ours.
      who.addToPrincipalPolicy(
        new iam.PolicyStatement({
          actions: ['ec2:RunInstances'],
          resources: [
            ec2Arn(`launch-template/${template.ref}`),
            ec2Arn('instance/*'),
            ec2Arn('volume/*'),
            ec2Arn('network-interface/*'),
            ec2Arn(`subnet/${subnet.subnetId}`),
            ec2Arn(`security-group/${boxFirewall.securityGroupId}`),
            ec2Arn(`security-group/${webFirewall.securityGroupId}`),
            `arn:${this.partition}:ec2:${this.region}::image/*`,
          ],
        }),
      );
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['ec2:CreateTags'], resources: [ec2Arn('instance/*'), ec2Arn('volume/*')], conditions: { StringEquals: { 'ec2:CreateAction': 'RunInstances' } } }));
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['iam:PassRole'], resources: [role.roleArn], conditions: { StringEquals: { 'iam:PassedToService': 'ec2.amazonaws.com' } } }));
      // Change and remove only our own boxes.
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['ec2:CreateTags', 'ec2:TerminateInstances'], resources: [ec2Arn('instance/*')], conditions: ours }));
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['ec2:DescribeInstances', 'ssm:DescribeInstanceInformation', 'ssm:GetCommandInvocation'], resources: ['*'] }));
      // Run the deploy command on our boxes only.
      who.addToPrincipalPolicy(
        new iam.PolicyStatement({ actions: ['ssm:SendCommand'], resources: [ec2Arn('instance/*')], conditions: { StringEquals: { 'ssm:resourceTag/project': 'games-drawer' } } }),
      );
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['ssm:SendCommand'], resources: [`arn:${this.partition}:ssm:${this.region}::document/AWS-RunShellScript`] }));
      // Point the front door at the new box, and nothing else in the zone.
      who.addToPrincipalPolicy(
        new iam.PolicyStatement({
          actions: ['route53:ChangeResourceRecordSets'],
          resources: [`arn:${this.partition}:route53:::hostedzone/*`],
          conditions: {
            'ForAllValues:StringEquals': {
              'route53:ChangeResourceRecordSetsNormalizedRecordNames': boxNames,
              'route53:ChangeResourceRecordSetsRecordTypes': ['A'],
              'route53:ChangeResourceRecordSetsActions': ['UPSERT'],
            },
          },
        }),
      );
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['route53:ListResourceRecordSets'], resources: [`arn:${this.partition}:route53:::hostedzone/*`] }));
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['route53:GetChange'], resources: [`arn:${this.partition}:route53:::change/*`] }));
      who.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['route53:ListHostedZonesByName'], resources: ['*'] }));
    };
    runTheFleet(deployRole);

    // ------------------------------------------------------------ spending guardrails
    const email = [{ subscriptionType: 'EMAIL', address: props.alertEmail }];
    const alert = (type: 'ACTUAL' | 'FORECASTED', percent: number) => ({
      notification: { notificationType: type, comparisonOperator: 'GREATER_THAN', threshold: percent, thresholdType: 'PERCENTAGE' },
      subscribers: email,
    });
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: { budgetName: 'games-drawer-monthly', budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: props.monthlyBudgetUsd, unit: 'USD' } },
      notificationsWithSubscribers: [alert('ACTUAL', 50), alert('ACTUAL', 80), alert('FORECASTED', 100)],
    });

    // The kill switch: at this much real spend in a month, Budgets tells a small function, which
    // stops every game server box (boxes come and go with deploys, so it finds them by tag).
    // Billing data lags by hours, so this is a backstop, not an instant cut-off. A stopped box gives
    // its public address back to AWS, which can hand it to someone else: they would get our
    // visitors, and could get an HTTPS certificate for our name. So it also deletes the A records
    // deploys point at boxes (the next launch puts them back). And while a box stands stopped, the
    // fleet tool launches nothing (deploy/fleet.ts), so a push can't start the spending again.
    const zoneArn = `arn:${this.partition}:route53:::hostedzone/${props.zone.hostedZoneId}`;
    const killTopic = new sns.Topic(this, 'KillSwitchTopic', { displayName: 'Games Drawer kill switch' });
    killTopic.addToResourcePolicy(
      new iam.PolicyStatement({ actions: ['sns:Publish'], principals: [new iam.ServicePrincipal('budgets.amazonaws.com')], resources: [killTopic.topicArn] }),
    );
    const stopBoxes = new lambda.Function(this, 'KillSwitch', {
      description: 'Games Drawer kill switch: stops every game server box, then deletes the A records that pointed at them',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: 'index.handler',
      timeout: cdk.Duration.seconds(30),
      code: lambda.Code.fromInline(KILL_SWITCH_CODE),
      environment: { ZONE_ID: props.zone.hostedZoneId, NAMES: boxNames.join(',') },
      logGroup: new logs.LogGroup(this, 'KillSwitchLogs', { retention: logs.RetentionDays.ONE_YEAR, removalPolicy: cdk.RemovalPolicy.DESTROY }),
    });
    stopBoxes.addToRolePolicy(new iam.PolicyStatement({ actions: ['ec2:DescribeInstances'], resources: ['*'] }));
    stopBoxes.addToRolePolicy(new iam.PolicyStatement({ actions: ['ec2:StopInstances'], resources: [ec2Arn('instance/*')], conditions: ours }));
    // Delete those A records, in the site's own zone only, and nothing else there.
    stopBoxes.addToRolePolicy(new iam.PolicyStatement({ actions: ['route53:ListResourceRecordSets'], resources: [zoneArn] }));
    stopBoxes.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['route53:ChangeResourceRecordSets'],
        resources: [zoneArn],
        conditions: {
          'ForAllValues:StringEquals': {
            'route53:ChangeResourceRecordSetsNormalizedRecordNames': boxNames,
            'route53:ChangeResourceRecordSetsRecordTypes': ['A'],
            'route53:ChangeResourceRecordSetsActions': ['DELETE'],
          },
        },
      }),
    );
    killTopic.addSubscription(new subs.LambdaSubscription(stopBoxes));
    new budgets.CfnBudget(this, 'KillSwitchBudget', {
      budget: { budgetName: 'games-drawer-kill-switch', budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: props.killSwitchUsd, unit: 'USD' } },
      notificationsWithSubscribers: [
        {
          notification: { notificationType: 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: 100, thresholdType: 'PERCENTAGE' },
          subscribers: [...email, { subscriptionType: 'SNS', address: killTopic.topicArn }],
        },
      ],
    });

    if (props.anomalyAlerts) {
      const monitor = new ce.CfnAnomalyMonitor(this, 'SpendMonitor', { monitorName: 'games-drawer', monitorType: 'DIMENSIONAL', monitorDimension: 'SERVICE' });
      new ce.CfnAnomalySubscription(this, 'SpendAlerts', {
        subscriptionName: 'games-drawer',
        frequency: 'DAILY',
        monitorArnList: [monitor.attrMonitorArn],
        subscribers: [{ type: 'EMAIL', address: props.alertEmail }],
        thresholdExpression: JSON.stringify({ Dimensions: { Key: 'ANOMALY_TOTAL_IMPACT_ABSOLUTE', MatchOptions: ['GREATER_THAN_OR_EQUAL'], Values: ['5'] } }),
      });
    }

    // ------------------------------------------------------------ the front door
    const frontDoor = props.frontDoor === 'cloudfront' ? new FrontDoor(this, 'FrontDoor', { domain: props.domain, zone: props.zone }) : null;

    // ------------------------------------------------------------ what the deploy workflow needs
    if (frontDoor) new cdk.CfnOutput(this, 'DistributionId', { value: frontDoor.distribution.distributionId });
    new cdk.CfnOutput(this, 'LaunchTemplateName', { value: LAUNCH_TEMPLATE_NAME });
    new cdk.CfnOutput(this, 'ReleaseBucket', { value: releases.bucketName });
    new cdk.CfnOutput(this, 'PipelinePage', {
      value: `https://${this.region}.console.aws.amazon.com/codesuite/codepipeline/pipelines/${PIPELINE.name}/view?region=${this.region}`,
      description: 'Where you approve a release to go live',
    });
    new cdk.CfnOutput(this, 'SharedDiskId', { value: sharedDisk.fileSystemId });

    // ------------------------------------------------------------ is the site up, and email when it isn't
    // Once a minute a small function loads the site's /healthz from outside, as a visitor would,
    // and records SiteUp (1 or 0). It also notes any of our boxes failing EC2's status checks: the
    // boxes change with every deploy, so no alarm can name them. (Route 53 health checks would need
    // us-east-1, which the account blocks: docs/metrics-plan.md.)
    const siteCheck = new lambda.Function(this, 'SiteCheck', {
      description: 'Games Drawer site check: loads /healthz every minute and records SiteUp',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: 'index.handler',
      timeout: cdk.Duration.seconds(30),
      memorySize: 128,
      code: lambda.Code.fromInline(SITE_CHECK_CODE),
      environment: { SITE_URL: `https://${props.domain}/healthz`, NAMESPACE: METRICS_NAMESPACE },
      logGroup: new logs.LogGroup(this, 'SiteCheckLogs', { retention: logs.RetentionDays.ONE_WEEK, removalPolicy: cdk.RemovalPolicy.DESTROY }),
    });
    siteCheck.addToRolePolicy(new iam.PolicyStatement({ actions: ['cloudwatch:PutMetricData'], resources: ['*'], conditions: { StringEquals: { 'cloudwatch:namespace': METRICS_NAMESPACE } } }));
    siteCheck.addToRolePolicy(new iam.PolicyStatement({ actions: ['ec2:DescribeInstances', 'ec2:DescribeInstanceStatus'], resources: ['*'] }));
    new events.Rule(this, 'SiteCheckEveryMinute', {
      description: 'Games Drawer: check the site is up, every minute',
      schedule: events.Schedule.rate(cdk.Duration.minutes(1)),
      targets: [new targets.LambdaFunction(siteCheck, { retryAttempts: 0 })],
    });

    // Alerts go to the same address as the budget's.
    const alertTopic = new sns.Topic(this, 'AlertTopic', { displayName: 'Games Drawer alerts' });
    alertTopic.addSubscription(new subs.EmailSubscription(props.alertEmail));
    const alarms = siteAlarms(this);
    for (const alarm of alarms) {
      alarm.addAlarmAction(new cwActions.SnsAction(alertTopic));
      alarm.addOkAction(new cwActions.SnsAction(alertTopic));
    }

    // ------------------------------------------------------------ security updates: a fresh box each night one is needed
    // The boxes install security updates nightly but never restart the game server or the relay
    // (that would end every table: setup.sh). So once a night, about 4am Pacific, a CodeBuild run
    // asks the live box whether anything needs a restart for an update (or the box wants a reboot),
    // and if so puts a fresh box live on the same release, just as a go-live does: the old box
    // finishes its games, for up to 3 hours (deploy/refresh.ts, deploy/README.md).
    //
    // It runs the live release's own deploy tools, which the go-live step leaves in the releases
    // bucket (REFRESH_COMMAND; none before the first go-live: a quiet night), with a role of its
    // own: everything the fleet tool needs and no more. Not the deploy role: that one can answer
    // the pipeline's approval and write releases, and this can do neither. It reads the pipeline's
    // state, to keep out of its way. (It may send to the alert topic: tools from before 2026-12-12
    // emailed when a refresh started. Today's don't: user, 2026-12-12.)
    const refreshRole = new iam.Role(this, 'RefreshRole', {
      description: 'Games Drawer nightly refresh: a fresh box on the live release when the live box needs a restart for security updates',
      assumedBy: new iam.ServicePrincipal('codebuild.amazonaws.com'),
    });
    runTheFleet(refreshRole);
    refreshRole.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['codepipeline:GetPipelineState'], resources: [pipelineArn] }));
    // Read only: the live release's deploy tools, and is the live release still in the bucket (kept
    // 60 days after it went live)? Listing lets S3 say a file isn't there, rather than "Access Denied".
    refreshRole.addToPrincipalPolicy(
      new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: [releases.arnForObjects(REFRESH.toolsKey), releases.arnForObjects('releases/*')] }),
    );
    refreshRole.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [releases.bucketArn] }));
    alertTopic.grantPublish(refreshRole);
    const refreshProject = new codebuild.Project(this, 'RefreshProject', {
      projectName: REFRESH.project,
      description: 'Games Drawer: each night, a fresh box on the live release if the live box needs a restart for security updates (deploy/README.md)',
      role: refreshRole,
      // No source: it fetches the live release's deploy tools itself.
      buildSpec: codebuild.BuildSpec.fromObject({
        version: '0.2',
        env: { variables: { CI: 'true' }, shell: 'bash' },
        phases: {
          install: { 'runtime-versions': { nodejs: 24 } },
          build: { commands: [REFRESH_COMMAND] },
        },
      }),
      environment: { buildImage: codebuild.LinuxBuildImage.STANDARD_7_0, computeType: codebuild.ComputeType.SMALL },
      environmentVariables: Object.fromEntries(
        Object.entries({ ...deployEnv, CANARY_PERCENT: '10', CANARY_MINUTES: '10', ALERT_TOPIC: alertTopic.topicArn }).map(([k, value]) => [k, { value }]),
      ),
      timeout: cdk.Duration.minutes(REFRESH.minutes),
      // One at a time: CodeBuild refuses a second while one runs.
      concurrentBuildLimit: 1,
      logging: { cloudWatch: { logGroup: buildLogs } },
    });
    // 12:00 UTC: 4am Pacific in winter, 5am in summer.
    new events.Rule(this, 'RefreshEachNight', {
      description: 'Games Drawer: the nightly check for security updates that need a fresh box (about 4am Pacific)',
      schedule: events.Schedule.cron({ minute: '0', hour: '12' }),
      targets: [new targets.CodeBuildProject(refreshProject, { retryAttempts: 0 })],
    });
    // An email when it fails, its only one. Not when it clears: that's just the next quiet night.
    const refreshFailed = new cw.Alarm(this, 'RefreshFailed', {
      alarmName: 'games-drawer-refresh-failed',
      alarmDescription:
        'Games Drawer: the nightly refresh for security updates failed. Its log is in CodeBuild, games-drawer-refresh. A failed refresh removes its new box, so the site stays on the box it was on (deploy/README.md).',
      metric: refreshProject.metricFailedBuilds({ statistic: 'Sum', period: cdk.Duration.minutes(5) }),
      threshold: 1,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    });
    refreshFailed.addAlarmAction(new cwActions.SnsAction(alertTopic));

    siteDashboard(this, problemLog, [...alarms, refreshFailed]);
  }
}

/** A box's health number (health.ts), for one slot. */
const health = (name: string, slot: string, statistic: string, period = cdk.Duration.minutes(1)) =>
  new cw.Metric({ namespace: METRICS_NAMESPACE, metricName: name, statistic, dimensionsMap: { Box: slot }, period, label: `Box ${slot}` });

/** The worst of every slot's number, each period: boxes come and go, so an alarm watches the slots. */
function worstBox(name: string, statistic: string, label: string, period = cdk.Duration.minutes(1)) {
  const ids = SLOTS.map((s) => `${name.toLowerCase()}${s}`);
  return new cw.MathExpression({
    expression: `MAX([${ids.join(', ')}])`,
    usingMetrics: Object.fromEntries(SLOTS.map((s, i) => [ids[i], health(name, s, statistic, period)])),
    label,
    period,
  });
}

/**
 * The email alerts (the user, 2026-12-06): the site down for 3 minutes, a box's CPU over 80% or
 * memory over 85% for 10 minutes, a disk over 80% full, or a box failing EC2's status checks; and
 * (2026-12-07) the game server over 80% of its own memory limit for 5 minutes. None for errors or
 * the relay: the dashboard shows those.
 *
 * None for staging either (the user, 2026-12-07): the health numbers come only from the live
 * site's boxes (metrics.ts), the site check loads the site itself, and it leaves a box being tried
 * out of its count of boxes failing a status check (SITE_CHECK_CODE).
 */
function siteAlarms(scope: Construct): cw.Alarm[] {
  const minute = cdk.Duration.minutes(1);
  const siteUp = new cw.Metric({ namespace: METRICS_NAMESPACE, metricName: 'SiteUp', statistic: 'Minimum', period: minute });
  return [
    // Missing counts as down: no answer from the check is no good news.
    new cw.Alarm(scope, 'SiteDown', {
      alarmName: 'games-drawer-site-down',
      alarmDescription: 'Games Drawer: the site has not answered for 3 minutes (the every-minute site check).',
      metric: siteUp,
      threshold: 1,
      comparisonOperator: cw.ComparisonOperator.LESS_THAN_THRESHOLD,
      evaluationPeriods: 3,
      datapointsToAlarm: 3,
      treatMissingData: cw.TreatMissingData.BREACHING,
    }),
    new cw.Alarm(scope, 'BoxCpuHigh', {
      alarmName: 'games-drawer-cpu-high',
      alarmDescription: 'Games Drawer: a box has been over 80% CPU for 10 minutes.',
      metric: worstBox('CPU', 'Average', 'Busiest box CPU (%)'),
      threshold: 80,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 10,
      datapointsToAlarm: 10,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    }),
    new cw.Alarm(scope, 'BoxMemoryHigh', {
      alarmName: 'games-drawer-memory-high',
      alarmDescription: 'Games Drawer: a box has been over 85% memory for 10 minutes.',
      metric: worstBox('Memory', 'Average', 'Fullest box memory (%)'),
      threshold: 85,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 10,
      datapointsToAlarm: 10,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    }),
    // systemd stops the game server at its limit (MemoryMax), ending every table on the box with
    // no crash line to show for it: this comes early enough to do something first.
    new cw.Alarm(scope, 'ServerMemoryHigh', {
      alarmName: 'games-drawer-server-memory-high',
      alarmDescription: `Games Drawer: a box's game server has been over 80% of its ${SERVER_MEMORY_MAX_MB} MB memory limit for 5 minutes. At the limit, systemd stops it and every table on that box ends.`,
      metric: worstBox('ServerMemory', 'Average', 'Fullest game server memory (% of its limit)'),
      threshold: 80,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 5,
      datapointsToAlarm: 5,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    }),
    new cw.Alarm(scope, 'BoxDiskFull', {
      alarmName: 'games-drawer-disk-full',
      alarmDescription: 'Games Drawer: a box’s own disk is over 80% full.',
      metric: worstBox('Disk', 'Maximum', 'Fullest disk (%)', cdk.Duration.minutes(5)),
      threshold: 80,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    }),
    // The site check only records this when some box is failing (no zeros), and never counts a
    // staging box.
    new cw.Alarm(scope, 'BoxStatusFailing', {
      alarmName: 'games-drawer-box-status-check',
      alarmDescription: 'Games Drawer: a box of the live site is failing an EC2 status check (a staging box is left out).',
      metric: new cw.Metric({ namespace: METRICS_NAMESPACE, metricName: 'BoxesFailingStatus', statistic: 'Maximum', period: minute }),
      threshold: 1,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    }),
  ];
}

/**
 * The CloudWatch dashboard (named GamesDrawer, as before). People: each live box sends one value a
 * minute, with no box name and no zeros, so a minute's Sum is the whole site and a missing minute
 * is nobody: over a longer period, Sum ÷ minutes is the average at once (metrics.ts). Health: each
 * box's own numbers every minute, by slot (health.ts). Then whether the site is up, the alerts,
 * and the problem feed (problems.ts).
 */
function siteDashboard(scope: Construct, problemLog: logs.ILogGroup, alarms: cw.Alarm[]) {
  const metric = (name: string, statistic: string, dims?: Record<string, string>) =>
    new cw.Metric({ namespace: METRICS_NAMESPACE, metricName: name, statistic, dimensionsMap: dims });
  // Each expression's metric needs its own name in a graph.
  let n = 0;
  /** People (or voice, or relay, or tables) at once, on average over each point's period. */
  const atOnce = (name: string, label: string, dims?: Record<string, string>, period = cdk.Duration.minutes(5)) => {
    const id = `m${n++}`;
    return new cw.MathExpression({ expression: `FILL(${id}, 0) / (PERIOD(${id}) / 60)`, usingMetrics: { [id]: metric(name, 'Sum', dims) }, label, period });
  };
  /**
   * The share of voice time that goes through the relay, in %: each minute counts who's in voice
   * and who of them is relayed, and a period adds those minutes up (one person relayed for one
   * minute of 26 minutes in voice is 3.85%).
   */
  const relayShare = (label: string, period: cdk.Duration) => {
    const [r, v] = [`r${n}`, `v${n++}`];
    return new cw.MathExpression({ expression: `100 * FILL(${r}, 0) / ${v}`, usingMetrics: { [r]: metric('OnRelay', 'Sum'), [v]: metric('InVoice', 'Sum') }, label, period });
  };
  /** People at a table for each table with someone at it: People ÷ Tables, no metric of its own. */
  const perTable = (label: string, period: cdk.Duration) => {
    const [p, t] = [`p${n}`, `t${n++}`];
    return new cw.MathExpression({ expression: `${p} / ${t}`, usingMetrics: { [p]: metric('People', 'Sum'), [t]: metric('Tables', 'Sum') }, label, period });
  };
  // Every game (River Game among them), from the list of games itself.
  const games = [...GAME_IDS.map((g) => ({ id: g as string, name: GAME_NAMES[g] })), { id: 'lobby', name: 'Choosing a game' }];
  const kindNames: Record<string, string> = { phone: 'Phones', tablet: 'Tablets', computer: 'Computers' };
  const day = cdk.Duration.days(1);
  const minute = cdk.Duration.minutes(1);
  /**
   * A number for the last few minutes: the most in any one minute then, or 0 if none was sent.
   * Each minute's Sum, not its Maximum: during a deploy both boxes send for the same minute, and
   * the site is the two together. MAX() of one series is a single number, and a widget's
   * expression must give a series ("must be TimeSeries", 2026-12-07): adding it to the series
   * times 0 makes every point that number, and the box shows the last.
   */
  const recent = (title: string, name: string, start: string) => {
    const id = `m${n++}`;
    return new cw.SingleValueWidget({
      title,
      width: 6,
      height: 4,
      start,
      metrics: [new cw.MathExpression({ expression: `FILL(${id}, 0) * 0 + MAX(FILL(${id}, 0))`, usingMetrics: { [id]: metric(name, 'Sum') }, label: title, period: minute })],
    });
  };
  /** Every minute's number for the whole site (both boxes added together during a deploy), 0 when none was sent. */
  const eachMinute = (name: string, label: string) => {
    const id = `m${n++}`;
    return new cw.MathExpression({ expression: `FILL(${id}, 0)`, usingMetrics: { [id]: metric(name, 'Sum') }, label, period: minute });
  };
  /** One of a box's health numbers, a line for each slot. */
  const healthGraph = (title: string, name: string, statistic: string, o: { max?: number; annotation?: cw.HorizontalAnnotation; width?: number } = {}) =>
    new cw.GraphWidget({
      title,
      width: o.width ?? 8,
      height: 6,
      left: SLOTS.map((s) => health(name, s, statistic, cdk.Duration.minutes(5))),
      leftYAxis: { min: 0, max: o.max, showUnits: false },
      leftAnnotations: o.annotation ? [o.annotation] : undefined,
    });

  // Each graph keeps its own period. Left to the console ("auto"), a day's view widened "Each
  // minute" to 5 minutes, and a Sum of 5 minutes drew two people as 10 (user, 2026-12-07). The
  // other graphs are right at any period (atOnce divides by it), so this changes only that line.
  const dashboard = new cw.Dashboard(scope, 'SiteDashboard', { dashboardName: 'GamesDrawer', defaultInterval: day, periodOverride: cw.PeriodOverride.INHERIT });
  dashboard.addWidgets(
    new cw.TextWidget({
      width: 24,
      height: 2,
      markdown:
        '## Games Drawer\nPeople at a table, counted by device (two tabs are one person; a family on one Wi-Fi is several). Automated tests and the staging site are left out. Days run midnight to midnight Pacific. Daily totals are on the admin page.',
    }),
  );
  dashboard.addWidgets(
    // Over the last few minutes, not this one: this minute's numbers may not have arrived yet.
    recent('At a table (most at once, last 5 minutes)', 'People', '-PT5M'),
    recent('In voice (most at once, last 5 minutes)', 'InVoice', '-PT5M'),
    recent('Tables with someone at them (most, last 5 minutes)', 'Tables', '-PT5M'),
    new cw.SingleValueWidget({
      title: 'Voice time through the relay (last hour)',
      width: 6,
      height: 4,
      start: '-PT1H',
      setPeriodToTimeRange: true,
      metrics: [relayShare('% of time in voice', cdk.Duration.hours(1))],
    }),
  );
  dashboard.addWidgets(
    new cw.GraphWidget({
      title: 'People at a table',
      width: 12,
      height: 7,
      // Each minute's Sum, the whole site (during a deploy both boxes send for the same minute).
      // Metric math can't take the busiest of those minutes per 5-minute point on a graph, so the
      // minutes themselves are drawn: the highest point is the busiest minute.
      left: [atOnce('People', 'At once (average)'), eachMinute('People', 'Each minute')],
      leftYAxis: { min: 0, showUnits: false },
    }),
    new cw.GraphWidget({
      title: 'People by game',
      width: 12,
      height: 7,
      stacked: true,
      left: games.map((g) => atOnce('People', g.name, { Game: g.id })),
      leftYAxis: { min: 0, showUnits: false },
    }),
  );
  dashboard.addWidgets(
    new cw.GraphWidget({
      title: 'Phone, tablet, computer',
      width: 8,
      height: 7,
      stacked: true,
      left: DEVICE_KINDS.map((k) => atOnce('People', kindNames[k] ?? k, { Kind: k })),
      leftYAxis: { min: 0, showUnits: false },
    }),
    new cw.GraphWidget({
      title: 'Tables, and people per table',
      width: 8,
      height: 7,
      left: [atOnce('Tables', 'Tables with someone at them (average)')],
      right: [perTable('People per table', cdk.Duration.minutes(5))],
      leftYAxis: { min: 0, showUnits: false },
      rightYAxis: { min: 0, showUnits: false },
    }),
    new cw.GraphWidget({
      title: 'Share of play time by game',
      width: 8,
      height: 7,
      view: cw.GraphWidgetView.PIE,
      setPeriodToTimeRange: true,
      left: games.filter((g) => g.id !== 'lobby').map((g) => metric('People', 'Sum', { Game: g.id }).with({ label: g.name })),
    }),
  );
  dashboard.addWidgets(
    new cw.GraphWidget({
      title: 'Voice, and how much goes through the relay',
      width: 12,
      height: 7,
      left: [atOnce('InVoice', 'In voice (average)'), atOnce('OnRelay', 'Through the relay (average)')],
      right: [relayShare('Through the relay (%)', cdk.Duration.minutes(5))],
      leftYAxis: { min: 0, showUnits: false },
      rightYAxis: { min: 0, max: 100, showUnits: false },
    }),
    // One value per Pacific day that ended, stamped at its noon, so any day-long period holds just
    // one. (A box finishing its games after a deploy may send the same day too: Maximum.)
    new cw.GraphWidget({
      title: 'Devices per day (last 30)',
      width: 12,
      height: 7,
      start: '-P30D',
      left: [metric('DevicesPerDay', 'Maximum').with({ period: day, label: 'Devices' })],
      leftYAxis: { min: 0, showUnits: false },
    }),
  );

  // Health, each box by its slot (two show during a deploy). Sent every minute, even with nobody
  // on: a gap means the box (or its sending) is in trouble.
  dashboard.addWidgets(
    new cw.TextWidget({
      width: 24,
      height: 1,
      markdown: '### Health: each box, by its slot (a to d), every minute',
    }),
  );
  dashboard.addWidgets(
    healthGraph('CPU (%)', 'CPU', 'Average', { max: 100, annotation: { value: 80, label: 'Alert after 10 minutes' }, width: 6 }),
    healthGraph('Memory (%)', 'Memory', 'Average', { max: 100, annotation: { value: 85, label: 'Alert after 10 minutes' }, width: 6 }),
    healthGraph(`Game server memory (% of its ${SERVER_MEMORY_MAX_MB} MB limit)`, 'ServerMemory', 'Average', {
      max: 100,
      annotation: { value: 80, label: 'Alert after 5 minutes' },
      width: 6,
    }),
    healthGraph('Disk (% full)', 'Disk', 'Maximum', { max: 100, annotation: { value: 80, label: 'Alert' }, width: 6 }),
  );
  dashboard.addWidgets(
    healthGraph('Lag: how long the server takes to get round to things (ms)', 'Lag', 'Maximum'),
    healthGraph('Connections open', 'Connections', 'Maximum'),
    healthGraph('Data sent out (bytes a minute)', 'DataOut', 'Average'),
  );
  dashboard.addWidgets(
    healthGraph(`Voice relay slots in use (of ${RELAY_SLOTS})`, 'RelaySlots', 'Maximum', { max: RELAY_SLOTS, annotation: { value: RELAY_SLOTS, label: 'All in use' } }),
    new cw.GraphWidget({
      title: 'Is the site up? (checked every minute from outside)',
      width: 8,
      height: 6,
      left: [new cw.Metric({ namespace: METRICS_NAMESPACE, metricName: 'SiteUp', statistic: 'Minimum', period: minute, label: 'Up (1) or down (0)' })],
      right: [new cw.Metric({ namespace: METRICS_NAMESPACE, metricName: 'BoxesFailingStatus', statistic: 'Maximum', period: minute, label: 'Boxes failing a status check' })],
      leftYAxis: { min: 0, max: 1, showUnits: false },
      rightYAxis: { min: 0, showUnits: false },
    }),
    new cw.AlarmStatusWidget({ title: 'Email alerts', width: 8, height: 6, alarms }),
  );

  // The problem feed: the latest, and how many of each kind.
  dashboard.addWidgets(
    new cw.LogQueryWidget({
      title: 'Latest problems',
      width: 16,
      height: 8,
      logGroupNames: [problemLog.logGroupName],
      view: cw.LogQueryVisualizationType.TABLE,
      queryLines: ['fields @timestamp, what, from, game, kind, browser, release, box, detail, where, n', 'sort @timestamp desc', 'limit 50'],
    }),
    new cw.LogQueryWidget({
      title: 'Problems by kind',
      width: 8,
      height: 8,
      logGroupNames: [problemLog.logGroupName],
      view: cw.LogQueryVisualizationType.TABLE,
      queryLines: ['stats count(*) as times by what, from', 'sort times desc'],
    }),
  );
}

/**
 * The nightly refresh's one build command (RefreshProject, which has no source). It fetches the
 * live release's deploy tools, which each go-live leaves in the releases bucket
 * (deploy/buildspec.go-live.yml, with TOOLS_RELEASE in them), and runs deploy/refresh.ts from
 * them. Until the first go-live there are none: a quiet night, not a failure. Any other trouble
 * fetching them fails the build, and the alarm emails. The script runs in a bash of its own (the
 * build image has bash, unzip and the AWS CLI), so its exit ends only it.
 */
export const REFRESH_COMMAND = `cat > refresh-tonight.sh <<'TONIGHT'
set -euo pipefail
zip="$(mktemp)"
if ! problem="$(aws s3api get-object --bucket "$RELEASE_BUCKET" --key '${REFRESH.toolsKey}' "$zip" 2>&1 >/dev/null)"; then
  # The role may list the bucket, so a missing file says NoSuchKey; anything else is trouble.
  if [[ "$problem" == *'(NoSuchKey)'* ]]; then
    echo 'No deploy tools yet: a go-live leaves them. Nothing to do tonight.'
    exit 0
  fi
  echo "$problem" >&2
  exit 1
fi
tools="$(mktemp -d)"
unzip -q "$zip" -d "$tools"
cd "$tools"
# This step may deploy, so packages' install scripts don't run in it.
npm ci --ignore-scripts
npx tsx deploy/refresh.ts
TONIGHT
bash refresh-tonight.sh`;

/**
 * The site check's function (AWS's Node runtime includes the SDK): /healthz answering ok is up,
 * anything else in 10 seconds is down. That goes at once, on its own, so a slow EC2 lookup can't
 * hold it past the function's time limit (no value counts as down). Then any of our running boxes
 * failing an EC2 status check, sent only when there are some. No alarms for staging: a box being
 * tried (gd:role candidate, deploy/fleet.ts) isn't counted while another box takes players. (With
 * none taking players, as after the kill switch, the box being tried is the site itself.)
 */
export const SITE_CHECK_CODE = `
const { CloudWatchClient, PutMetricDataCommand } = require('@aws-sdk/client-cloudwatch');
const { EC2Client, DescribeInstancesCommand, DescribeInstanceStatusCommand } = require('@aws-sdk/client-ec2');
exports.handler = async () => {
  const at = new Date();
  let up = 0;
  try {
    const res = await fetch(process.env.SITE_URL, { signal: AbortSignal.timeout(10000), headers: { 'cache-control': 'no-cache' } });
    const body = res.ok ? await res.json() : null;
    up = body && body.ok === true ? 1 : 0;
  } catch (err) {
    console.log('Site check failed:', String(err));
  }
  const cloudWatch = new CloudWatchClient({});
  await cloudWatch.send(new PutMetricDataCommand({ Namespace: process.env.NAMESPACE, MetricData: [{ MetricName: 'SiteUp', Value: up, Unit: 'Count', Timestamp: at }] }));
  let failing = 0;
  try {
    const ec2 = new EC2Client({});
    const found = await ec2.send(new DescribeInstancesCommand({
      Filters: [{ Name: 'tag:project', Values: ['games-drawer'] }, { Name: 'instance-state-name', Values: ['running'] }],
    }));
    const boxes = (found.Reservations || []).flatMap((r) => r.Instances || []);
    const role = (i) => ((i.Tags || []).find((t) => t.Key === 'gd:role') || {}).Value;
    const someoneLive = boxes.some((i) => role(i) === 'current');
    const ids = boxes.filter((i) => !(someoneLive && role(i) === 'candidate')).map((i) => i.InstanceId);
    if (ids.length) {
      const status = await ec2.send(new DescribeInstanceStatusCommand({ InstanceIds: ids }));
      failing = (status.InstanceStatuses || []).filter((s) =>
        (s.InstanceStatus && s.InstanceStatus.Status === 'impaired') || (s.SystemStatus && s.SystemStatus.Status === 'impaired')).length;
    }
  } catch (err) {
    console.log('Status check lookup failed:', String(err));
  }
  if (failing) await cloudWatch.send(new PutMetricDataCommand({ Namespace: process.env.NAMESPACE, MetricData: [{ MetricName: 'BoxesFailingStatus', Value: failing, Unit: 'Count', Timestamp: at }] }));
  return { up };
};
`;

/**
 * The kill switch's function (AWS's Node runtime includes the SDK): stop every box, then delete
 * the A records deploys point at boxes (NAMES, in the zone ZONE_ID). Every box is stopped by then,
 * so each of those records points at an address AWS has taken back; a retry (after a failure)
 * finds the boxes already stopped and still deletes them. Records CloudFront's own names alias
 * to it are never touched.
 */
export const KILL_SWITCH_CODE = `
const { EC2Client, DescribeInstancesCommand, StopInstancesCommand } = require('@aws-sdk/client-ec2');
const { Route53Client, ListResourceRecordSetsCommand, ChangeResourceRecordSetsCommand } = require('@aws-sdk/client-route-53');
exports.handler = async () => {
  const ec2 = new EC2Client({});
  const found = await ec2.send(new DescribeInstancesCommand({
    Filters: [{ Name: 'tag:project', Values: ['games-drawer'] }, { Name: 'instance-state-name', Values: ['pending', 'running'] }],
  }));
  const ids = (found.Reservations || []).flatMap((r) => (r.Instances || []).map((i) => i.InstanceId));
  if (ids.length) await ec2.send(new StopInstancesCommand({ InstanceIds: ids }));
  console.log('Stopped', ids);
  const names = new Set(process.env.NAMES.split(',').map((n) => n.toLowerCase() + '.'));
  const route53 = new Route53Client({});
  const doomed = [];
  let from = {};
  for (;;) {
    const page = await route53.send(new ListResourceRecordSetsCommand({ HostedZoneId: process.env.ZONE_ID, ...from }));
    for (const r of page.ResourceRecordSets || []) {
      if (r.Type === 'A' && !r.AliasTarget && names.has(String(r.Name).toLowerCase())) doomed.push(r);
    }
    if (!page.IsTruncated) break;
    from = { StartRecordName: page.NextRecordName, StartRecordType: page.NextRecordType, StartRecordIdentifier: page.NextRecordIdentifier };
  }
  if (doomed.length) {
    await route53.send(new ChangeResourceRecordSetsCommand({
      HostedZoneId: process.env.ZONE_ID,
      ChangeBatch: { Comment: 'Games Drawer kill switch: the boxes are stopped', Changes: doomed.map((r) => ({ Action: 'DELETE', ResourceRecordSet: r })) },
    }));
  }
  console.log('Deleted the A records of', doomed.map((r) => r.Name));
  return { stopped: ids, deleted: doomed.map((r) => r.Name) };
};
`;

/**
 * Commands run once when a box first boots: record where things are and install the deploy
 * command. The fleet tool then starts its release on it (deploy/setup.sh installs the rest).
 */
export function bootScript(o: { domain: string; bucket: string; region: string; fileSystem: string; frontDoor: 'cloudfront' | 'direct' }): string[] {
  const deployCmd = fs.readFileSync(path.join(repoRoot, 'deploy', 'games-drawer-deploy'), 'utf8').replace(/\r\n/g, '\n');
  if (deployCmd.includes('GAMES_DRAWER_EOF')) throw new Error('deploy script contains the heredoc marker');
  return [
    'set -euo pipefail',
    'install -d -m 755 /etc/games-drawer',
    `printf 'DOMAIN=%s\\nBUCKET=%s\\nREGION=%s\\nFILE_SYSTEM=%s\\nFRONT_DOOR=%s\\n' '${o.domain}' '${o.bucket}' '${o.region}' '${o.fileSystem}' '${o.frontDoor}' > /etc/games-drawer/deploy.env`,
    "cat > /usr/local/bin/games-drawer-deploy <<'GAMES_DRAWER_EOF'",
    deployCmd.trimEnd(),
    'GAMES_DRAWER_EOF',
    'chmod 755 /usr/local/bin/games-drawer-deploy',
  ];
}
