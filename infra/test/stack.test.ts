import vm from 'node:vm';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it, vi } from 'vitest';
import { GamesDrawerDnsStack } from '../lib/edge';
import { GamesDrawerGitHubStack } from '../lib/github';
import { GAME_IDS, GAME_NAMES } from '@tank/shared';
import { PIPELINE } from '../../deploy/pipeline';
import { bootScript, GamesDrawerStack, LAUNCH_TEMPLATE_NAME, METRICS_NAMESPACE, PROBLEM_LOG_GROUP, RELAY_SLOTS, SITE_CHECK_CODE, type GamesDrawerProps } from '../lib/stack';
import { METRICS_NAMESPACE as SERVER_NAMESPACE } from '../../packages/server/src/metrics';
import { PROBLEM_LOG_GROUP as SERVER_PROBLEM_LOG_GROUP } from '../../packages/server/src/problems';

function synth(over: Partial<GamesDrawerProps> = {}) {
  const app = new cdk.App();
  const env = { region: 'us-east-2' };
  const dns = new GamesDrawerDnsStack(app, 'Dns', { env, domain: 'games.example.com' });
  const stack = new GamesDrawerStack(app, 'Test', {
    env,
    domain: 'games.example.com',
    zone: dns.zone,
    alertEmail: 'alerts@example.com',
    githubRepo: 'owner/games-drawer',
    githubConnectionArn: 'arn:aws:codeconnections:us-east-2:123456789012:connection/abc',
    deployRoleArn: 'arn:aws:iam::123456789012:role/games-drawer-deploy',
    frontDoor: 'cloudfront',
    monthlyBudgetUsd: 30,
    killSwitchUsd: 75,
    ...over,
  });
  return Template.fromStack(stack);
}

type Ingress = { FromPort: number; ToPort: number; IpProtocol: string; CidrIp?: string; SourcePrefixListId?: unknown; SourceSecurityGroupId?: unknown };

describe('Games Drawer AWS stack (the boxes)', () => {
  const t = synth();

  it('launches boxes from a template: small, unable to bill extra for CPU, and gone once shut down', () => {
    t.resourceCountIs('AWS::EC2::Instance', 0);
    t.hasResourceProperties('AWS::EC2::LaunchTemplate', {
      LaunchTemplateName: LAUNCH_TEMPLATE_NAME,
      LaunchTemplateData: {
        InstanceType: 't4g.micro',
        CreditSpecification: { CpuCredits: 'standard' },
        InstanceInitiatedShutdownBehavior: 'terminate',
        MetadataOptions: { HttpTokens: 'required', InstanceMetadataTags: 'enabled' },
        BlockDeviceMappings: [{ Ebs: { Encrypted: true, VolumeType: 'gp3', DeleteOnTermination: true } }],
        NetworkInterfaces: [Match.objectLike({ AssociatePublicIpAddress: true, DeviceIndex: 0 })],
      },
    });
  });

  it('lets the boxes ask Rekognition about photos people add, and nothing else of it', () => {
    const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
    expect(policies).toContain('"Action":"rekognition:DetectModerationLabels"');
    expect(policies.match(/rekognition:/g)).toHaveLength(1);
  });

  it('lets the boxes send their minute counts and health to CloudWatch, into the site’s own namespaces only (the new one, and the old one for a box still on an older release)', () => {
    expect(METRICS_NAMESPACE).toBe(SERVER_NAMESPACE);
    const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
    expect(policies).toContain('"Action":"cloudwatch:PutMetricData","Condition":{"StringEquals":{"cloudwatch:namespace":["GamesDrawer","GamesDrawer2"]}}');
    // The site check's own: the new namespace only.
    expect(policies).toContain('"Action":"cloudwatch:PutMetricData","Condition":{"StringEquals":{"cloudwatch:namespace":"GamesDrawer2"}}');
    expect(policies.match(/cloudwatch:/g)).toHaveLength(4); // each action and its condition key
  });

  it('keeps the problem feed 30 days, in a log group only the boxes write to', () => {
    expect(PROBLEM_LOG_GROUP).toBe(SERVER_PROBLEM_LOG_GROUP);
    t.hasResourceProperties('AWS::Logs::LogGroup', { LogGroupName: 'games-drawer-problems', RetentionInDays: 30 });
    const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
    expect(policies).toMatch(/"Action":\["logs:CreateLogStream","logs:PutLogEvents"\]/);
  });

  it('has one dashboard: each game (River Game too), phone/tablet/computer, people per table, each box’s health, the site check and the problem feed', () => {
    t.resourceCountIs('AWS::CloudWatch::Dashboard', 1);
    const body = JSON.stringify(Object.values(t.findResources('AWS::CloudWatch::Dashboard'))[0]);
    for (const name of GAME_IDS.map((g) => GAME_NAMES[g])) expect(body).toContain(name);
    expect(body).toContain('River Game');
    expect(body).toContain('PERIOD(');
    expect(body).toContain('\\"view\\":\\"pie\\"');
    expect(body).toContain('GamesDrawer2');
    expect(body).not.toMatch(/\\"GamesDrawer\\"/); // never the old namespace
    expect(body).not.toContain('DevicesToday');
    expect(body).toContain('Devices per day');
    expect(body).toContain('midnight to midnight Pacific');
    for (const kind of ['\\"Kind\\",\\"phone\\"', '\\"Kind\\",\\"tablet\\"', '\\"Kind\\",\\"computer\\"']) expect(body).toContain(kind);
    expect(body).toMatch(/p\d+ \/ t\d+/); // People ÷ Tables, no metric of its own
    for (const name of ['CPU', 'Memory', 'Disk', 'Lag', 'Connections', 'DataOut', 'RelaySlots', 'SiteUp', 'BoxesFailingStatus']) expect(body).toContain(`\\"${name}\\"`);
    expect(body).toContain(`of ${RELAY_SLOTS}`);
    expect(RELAY_SLOTS).toBe(60);
    expect(body).toContain('{"Ref":"ProblemFeed'); // the problem feed's log group
    expect(body).toContain('stats count(*)');
  });

  it('shows the most at once in the last few minutes from the whole site, both boxes added together during a deploy', () => {
    const body = JSON.parse(
      (Object.values(t.findResources('AWS::CloudWatch::Dashboard'))[0] as { Properties: { DashboardBody: { 'Fn::Join': [string, unknown[]] } } }).Properties.DashboardBody['Fn::Join'][1]
        .map((p) => (typeof p === 'string' ? p : 'x')) // (a token, inside a string: the region, the log group)
        .join(''),
    ) as { widgets: { properties: { title?: string; metrics?: unknown[][]; period?: number; setPeriodToTimeRange?: boolean } }[] };
    const tiles = ['At a table (most at once, last 5 minutes)', 'In voice (most at once, last 5 minutes)', 'Tables with someone at them (most, last 5 minutes)'];
    for (const [i, name] of [['People'], ['InVoice'], ['Tables']].entries()) {
      const tile = body.widgets.find((w) => w.properties.title === tiles[i])!.properties;
      expect(tile.setPeriodToTimeRange).toBeFalsy();
      const [expression, metric] = tile.metrics!;
      // Each minute's Sum (two boxes' values for the same minute are added), then the most of those minutes.
      expect(expression[0]).toMatchObject({ expression: expect.stringMatching(/^MAX\(FILL\(m\d+, 0\)\)$/) });
      expect(metric).toEqual(expect.arrayContaining(['GamesDrawer2', name[0], expect.objectContaining({ stat: 'Sum', period: 60, visible: false })]));
    }
  });

  it('checks the site from outside every minute, and emails the budget’s address when something’s wrong', () => {
    t.hasResourceProperties('AWS::Lambda::Function', {
      Description: Match.stringLikeRegexp('site check'),
      Environment: { Variables: { SITE_URL: 'https://games.example.com/healthz', NAMESPACE: 'GamesDrawer2' } },
      Code: { ZipFile: Match.stringLikeRegexp('DescribeInstanceStatusCommand') },
    });
    t.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'rate(1 minute)' });
    t.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'email', Endpoint: 'alerts@example.com' });
    const alarms = Object.values(t.findResources('AWS::CloudWatch::Alarm')) as { Properties: any }[];
    const by = Object.fromEntries(alarms.map((a) => [a.Properties.AlarmName, a.Properties]));
    expect(Object.keys(by).sort()).toEqual(['games-drawer-box-status-check', 'games-drawer-cpu-high', 'games-drawer-disk-full', 'games-drawer-memory-high', 'games-drawer-site-down']);
    // Down: no good answer for 3 minutes running (no answer at all counts as down).
    expect(by['games-drawer-site-down']).toMatchObject({ MetricName: 'SiteUp', Namespace: 'GamesDrawer2', Threshold: 1, ComparisonOperator: 'LessThanThreshold', EvaluationPeriods: 3, DatapointsToAlarm: 3, TreatMissingData: 'breaching', Period: 60 });
    // A box over 80% CPU or 85% memory for 10 minutes; a disk over 80%: the worst slot, whichever box is in it.
    expect(by['games-drawer-cpu-high']).toMatchObject({ Threshold: 80, EvaluationPeriods: 10, DatapointsToAlarm: 10, ComparisonOperator: 'GreaterThanThreshold' });
    expect(by['games-drawer-memory-high']).toMatchObject({ Threshold: 85, EvaluationPeriods: 10, DatapointsToAlarm: 10 });
    expect(by['games-drawer-disk-full']).toMatchObject({ Threshold: 80 });
    for (const name of ['games-drawer-cpu-high', 'games-drawer-memory-high', 'games-drawer-disk-full']) {
      expect(JSON.stringify(by[name].Metrics)).toContain('MAX([');
      expect(JSON.stringify(by[name].Metrics).match(/"Name":"Box"/g)).toHaveLength(4);
    }
    expect(by['games-drawer-box-status-check']).toMatchObject({ MetricName: 'BoxesFailingStatus', Threshold: 1, ComparisonOperator: 'GreaterThanOrEqualToThreshold', TreatMissingData: 'notBreaching' });
    for (const a of alarms) {
      expect(a.Properties.AlarmActions).toHaveLength(1);
      expect(a.Properties.OKActions).toHaveLength(1);
    }
    // None for errors or the relay.
    expect(JSON.stringify(alarms)).not.toMatch(/RelaySlots|problems/);
  });

  it('sends whether the site is up before looking up the boxes’ status checks, so a slow EC2 can’t make it look down', async () => {
    const put: { MetricName: string; Value: number }[][] = [];
    let ec2Calls = 0;
    let status = 'ok';
    let hang = true;
    class Command {
      constructor(public input: { MetricData?: { MetricName: string; Value: number }[] }) {}
    }
    const sdk = {
      '@aws-sdk/client-cloudwatch': {
        CloudWatchClient: class {
          send = async (c: Command) => void put.push(c.input.MetricData!);
        },
        PutMetricDataCommand: Command,
      },
      '@aws-sdk/client-ec2': {
        EC2Client: class {
          send = (c: Command) => {
            ec2Calls++;
            if (hang) return new Promise(() => {}); // EC2 answering slowly, past the function's time limit
            return Promise.resolve(c instanceof sdk['@aws-sdk/client-ec2'].DescribeInstancesCommand ? { Reservations: [{ Instances: [{ InstanceId: 'i-1' }] }] } : { InstanceStatuses: [{ InstanceStatus: { Status: status } }] });
          };
        },
        DescribeInstancesCommand: class extends Command {},
        DescribeInstanceStatusCommand: class extends Command {},
      },
    };
    const exports: { handler?: () => Promise<{ up: number }> } = {};
    vm.runInNewContext(SITE_CHECK_CODE, {
      require: (id: keyof typeof sdk) => sdk[id],
      exports,
      process: { env: { SITE_URL: 'https://games.example.com/healthz', NAMESPACE: 'GamesDrawer2' } },
      fetch: async () => new Response(JSON.stringify({ ok: true })),
      AbortSignal,
      console: { log() {} },
    });
    void exports.handler!();
    await vi.waitFor(() => expect(ec2Calls).toBe(1));
    expect(put).toEqual([[expect.objectContaining({ MetricName: 'SiteUp', Value: 1 })]]);
    // With EC2 answering: a box failing its status check is sent too; none failing sends nothing more.
    hang = false;
    status = 'impaired';
    await exports.handler!();
    expect(put.slice(1)).toEqual([[expect.objectContaining({ MetricName: 'SiteUp', Value: 1 })], [expect.objectContaining({ MetricName: 'BoxesFailingStatus', Value: 1 })]]);
    status = 'ok';
    await exports.handler!();
    expect(put.slice(3)).toEqual([[expect.objectContaining({ MetricName: 'SiteUp', Value: 1 })]]);
  });

  it('keeps what matters off the boxes: a shared disk that survives them, reachable only from them', () => {
    t.hasResource('AWS::EFS::FileSystem', { DeletionPolicy: 'Retain', Properties: Match.objectLike({ Encrypted: true }) });
    t.hasResourceProperties('AWS::EC2::SecurityGroupIngress', { IpProtocol: 'tcp', FromPort: 2049, ToPort: 2049, SourceSecurityGroupId: Match.anyValue() });
  });

  it('has none of the pricey extras: no NAT gateway, load balancer or fixed address', () => {
    for (const type of ['AWS::EC2::NatGateway', 'AWS::ElasticLoadBalancingV2::LoadBalancer', 'AWS::EC2::EIP']) t.resourceCountIs(type, 0);
  });

  it('opens the voice relay to everyone, web only to CloudFront, port 80 between boxes, and no SSH', () => {
    const groups = Object.values(t.findResources('AWS::EC2::SecurityGroup')) as { Properties: { SecurityGroupIngress?: Ingress[] } }[];
    const inline = groups.flatMap((g) => g.Properties.SecurityGroupIngress ?? []);
    const separate = (Object.values(t.findResources('AWS::EC2::SecurityGroupIngress')) as { Properties: Ingress }[]).map((r) => r.Properties);
    const rules = [...inline, ...separate];
    const open = rules.filter((r) => r.CidrIp === '0.0.0.0/0').map((r) => `${r.IpProtocol}:${r.FromPort}-${r.ToPort}`).sort();
    expect(open).toEqual(['tcp:3478-3478', 'udp:3478-3478', 'udp:49152-49352']);
    expect(rules.some((r) => r.FromPort === 80 && r.SourcePrefixListId)).toBe(true);
    expect(rules.some((r) => r.FromPort === 8080 && r.SourceSecurityGroupId)).toBe(true);
    expect(rules.some((r) => r.FromPort === 22 || r.FromPort === 443)).toBe(false);
  });

  it('lets a box make the shared secrets, never replace them', () => {
    const statements = Object.values(t.findResources('AWS::IAM::Policy')).flatMap((p) => p.Properties.PolicyDocument.Statement);
    const puts = statements.filter((s) => JSON.stringify(s.Action).includes('ssm:PutParameter'));
    expect(puts).toHaveLength(1);
    expect(puts[0].Condition).toEqual({ StringEquals: { 'ssm:Overwrite': 'false' } });
  });

  it('keeps release bundles private', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
    });
  });

  it('emails at 50% and 80% of the monthly budget and when it is forecast to go over', () => {
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: { BudgetName: 'games-drawer-monthly', BudgetLimit: { Amount: 30, Unit: 'USD' } },
      NotificationsWithSubscribers: [
        { Notification: { NotificationType: 'ACTUAL', Threshold: 50 }, Subscribers: [{ Address: 'alerts@example.com' }] },
        { Notification: { NotificationType: 'ACTUAL', Threshold: 80 } },
        { Notification: { NotificationType: 'FORECASTED', Threshold: 100 } },
      ],
    });
  });

  it('stops every box by itself when real spend reaches the kill-switch amount', () => {
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: { BudgetName: 'games-drawer-kill-switch', BudgetLimit: { Amount: 75 } },
      NotificationsWithSubscribers: [
        {
          Notification: { NotificationType: 'ACTUAL', Threshold: 100 },
          Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'alerts@example.com' }, { SubscriptionType: 'SNS', Address: { Ref: Match.stringLikeRegexp('KillSwitchTopic') } }],
        },
      ],
    });
    t.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'lambda' });
    t.hasResourceProperties('AWS::Lambda::Function', { Description: Match.stringLikeRegexp('kill switch'), Code: { ZipFile: Match.stringLikeRegexp('StopInstancesCommand') } });
    // It can stop only our boxes.
    const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
    expect(policies).toMatch(/"ec2:StopInstances","Condition":\{"StringEquals":\{"aws:ResourceTag\/project":"games-drawer"\}\}/);
  });

  it('deploys from inside the account: a push gets every test, then staging; going live waits for approval', () => {
    const pipelines = Object.values(t.findResources('AWS::CodePipeline::Pipeline')) as { Properties: any }[];
    expect(pipelines).toHaveLength(1);
    const p = pipelines[0].Properties;
    expect(p).toMatchObject({ Name: PIPELINE.name, PipelineType: 'V2', ExecutionMode: 'SUPERSEDED' });
    expect(p.Stages.map((s: any) => s.Name)).toEqual(['Source', 'Test', 'Staging', PIPELINE.production]);
    const [from, test, staging, production] = p.Stages.map((s: any) => s.Actions);
    expect(from[0].Configuration).toMatchObject({
      ConnectionArn: 'arn:aws:codeconnections:us-east-2:123456789012:connection/abc',
      FullRepositoryId: 'owner/games-drawer',
      BranchName: 'main',
    });
    expect(from[0].Configuration.DetectChanges ?? true).toBe(true);
    // CodePipeline refuses a variables namespace named like an output artifact, which only shows
    // when the stack deploys.
    const actions = p.Stages.flatMap((s: any) => s.Actions);
    const artifacts = actions.flatMap((a: any) => (a.OutputArtifacts ?? []).map((o: any) => o.Name));
    const namespaces = actions.map((a: any) => a.Namespace).filter(Boolean);
    expect(namespaces).toEqual(['SourceVariables']);
    expect(namespaces.filter((n: string) => artifacts.includes(n))).toEqual([]);
    expect(test[0].OutputArtifacts).toEqual([{ Name: 'Release' }]);
    expect(staging).toHaveLength(1);
    const [approve, goLive] = [...production].sort((a: any, b: any) => a.RunOrder - b.RunOrder);
    expect(approve).toMatchObject({ Name: PIPELINE.approve, RunOrder: 1, ActionTypeId: { Category: 'Approval', Provider: 'Manual' }, TimeoutInMinutes: 30 * 24 * 60 });
    expect(approve.Configuration.ExternalEntityLink).toBe('https://staging.games.example.com');
    expect(approve.Configuration.CustomData).toContain('#{SourceVariables.CommitId}');
    expect(approve.Configuration.CustomData.length).toBeLessThan(900);
    expect(goLive).toMatchObject({ Name: 'GoLive', RunOrder: 2 });
    for (const deploy of [staging[0], goLive]) {
      expect(deploy.InputArtifacts).toEqual([{ Name: 'Source' }, { Name: 'Release' }]);
      expect(deploy.Configuration.EnvironmentVariables).toContain('#{SourceVariables.CommitId}');
    }

    // A project for each step. None builds on a push by itself, and none has a limit on builds at
    // once (CodeBuild refuses those over it, so a push would be lost).
    const projects = Object.values(t.findResources('AWS::CodeBuild::Project')).map((r: any) => r.Properties);
    expect(Object.fromEntries(projects.map((x) => [x.Name, x.Source.BuildSpec]))).toEqual({
      'games-drawer-test': 'deploy/buildspec.yml',
      'games-drawer-staging': 'deploy/buildspec.staging.yml',
      'games-drawer-go-live': 'deploy/buildspec.go-live.yml',
    });
    for (const x of projects) {
      expect(x.Source.Type).toBe('CODEPIPELINE');
      expect(x.Triggers?.Webhook).toBeFalsy();
      expect(x.ConcurrentBuildLimit).toBeUndefined();
      expect(x.Environment.ComputeType).toBe('BUILD_GENERAL1_SMALL');
    }
    // No GitHub sign-in link (the organization doesn't allow one); the project runs as the role
    // from the GitHub stack, which this stack gives the deploy permissions.
    t.resourceCountIs('AWS::IAM::OIDCProvider', 0);
    for (const name of ['games-drawer-staging', 'games-drawer-go-live']) {
      t.hasResourceProperties('AWS::CodeBuild::Project', { Name: name, ServiceRole: 'arn:aws:iam::123456789012:role/games-drawer-deploy' });
    }
    // The step that runs the repo's tests can't deploy, approve, or write what the boxes run.
    const byRole = (id: RegExp) => JSON.stringify(Object.entries(t.findResources('AWS::IAM::Policy')).filter(([key]) => id.test(key)));
    const testing = byRole(/^TestProjectRole/);
    expect(testing).toContain('PipelineFiles');
    expect(testing).not.toMatch(/Releases|ec2:|ssm:|route53:|codepipeline:|iam:PassRole/);
    const roles = JSON.stringify(Object.entries(t.findResources('AWS::IAM::Role')).filter(([key]) => /^TestProjectRole/.test(key)));
    expect(roles).not.toContain('ManagedPolicyArns');
    t.hasResourceProperties('AWS::IAM::Policy', { Roles: ['games-drawer-deploy'], PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: 'ec2:RunInstances' })]) } });
    const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
    // The boxes may read the admin password hash and their shared secrets, and no other parameter.
    expect(policies).toContain('parameter/games-drawer/admin-password-hash');
    expect(policies).toContain('parameter/games-drawer/secrets');
    // Deploys may only move the front door's origin record, and only end our own boxes.
    expect(policies).toContain('"route53:ChangeResourceRecordSetsNormalizedRecordNames":["origin.games.example.com"]');
    expect(policies).toMatch(/"ec2:TerminateInstances"\],"Condition":\{"StringEquals":\{"aws:ResourceTag\/project":"games-drawer"\}\}/);
    // It may answer that one approval and no other.
    expect(policies).toContain(':games-drawer/Production/Approve');
    expect(byRole(/^PipelineRole/)).toContain('"codeconnections:UseConnection"');
    // Nothing broad: no wildcard actions anywhere.
    expect(policies).not.toMatch(/"Action":"\*"|"[a-z0-9-]+:\*"/);
  });

  it('pins the machine image once one is chosen', () => {
    const pinned = synth({ amiId: 'ami-0123456789abcdef0' });
    expect(JSON.stringify(pinned.toJSON())).toContain('ami-0123456789abcdef0');
    expect(JSON.stringify(t.toJSON())).toContain('canonical/ubuntu/server/24.04');
  });

  it('adds cost-spike alerts only when asked', () => {
    t.resourceCountIs('AWS::CE::AnomalyMonitor', 0);
    synth({ anomalyAlerts: true }).resourceCountIs('AWS::CE::AnomalySubscription', 1);
  });
});

describe('the front door and the DNS zone', () => {
  const t = synth();

  it('answers for the domain, www and staging over HTTPS, and passes everything to the box uncached', () => {
    // The certificate is asked for in us-east-1 (CloudFront's region) from this stack: the organization allows no stacks there.
    t.hasResourceProperties('AWS::CloudFormation::CustomResource', {
      DomainName: 'games.example.com',
      SubjectAlternativeNames: ['www.games.example.com', 'staging.games.example.com'],
      Region: 'us-east-1',
    });
    t.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Aliases: ['games.example.com', 'www.games.example.com', 'staging.games.example.com'],
        Origins: [Match.objectLike({ DomainName: 'origin.games.example.com', CustomOriginConfig: Match.objectLike({ OriginProtocolPolicy: 'http-only', HTTPPort: 80 }) })],
        DefaultCacheBehavior: Match.objectLike({
          ViewerProtocolPolicy: 'redirect-to-https',
          // CachingDisabled, and every header (with CloudFront's) to the box.
          CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
          OriginRequestPolicyId: '33f36d7e-f396-46d9-90e0-52428a34d9dc',
        }),
        CacheBehaviors: [Match.objectLike({ PathPattern: '/assets/*', CachePolicyId: '658327ea-f89d-4fab-a63d-7e88639e58f6' })],
      }),
    });
    // The site, www and staging all point at CloudFront (IPv4 and IPv6). origin. is left to deploys.
    t.resourceCountIs('AWS::Route53::RecordSet', 6);
  });

  it('keeps the domain’s DNS zone on its own, even if the stack goes', () => {
    const app = new cdk.App();
    const dns = Template.fromStack(new GamesDrawerDnsStack(app, 'Dns', { env: { region: 'us-east-2' }, domain: 'games.example.com' }));
    dns.hasResource('AWS::Route53::HostedZone', { DeletionPolicy: 'Retain', Properties: { Name: 'games.example.com.' } });
    // It says the domain sends no email, so forged mail "from" it is rejected.
    dns.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'TXT', Name: 'games.example.com.', ResourceRecords: ['"v=spf1 -all"'] });
    dns.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'TXT', Name: '_dmarc.games.example.com.', ResourceRecords: ['"v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s"'] });
    dns.resourceCountIs('AWS::Route53::RecordSet', 3);
  });
});

describe('without CloudFront (frontDoor: direct)', () => {
  const t = synth({ frontDoor: 'direct' });

  it('has no CloudFront or certificate request: Caddy on the boxes does HTTPS', () => {
    t.resourceCountIs('AWS::CloudFront::Distribution', 0);
    t.resourceCountIs('AWS::CloudFormation::CustomResource', 0);
    t.resourceCountIs('AWS::Route53::RecordSet', 0);
  });

  it('opens the boxes to players directly: HTTP, HTTPS and HTTP/3, with the voice relay as before', () => {
    const groups = Object.values(t.findResources('AWS::EC2::SecurityGroup')) as { Properties: { SecurityGroupIngress?: Ingress[] } }[];
    const rules = groups.flatMap((g) => g.Properties.SecurityGroupIngress ?? []);
    const open = rules.filter((r) => r.CidrIp === '0.0.0.0/0').map((r) => `${r.IpProtocol}:${r.FromPort}-${r.ToPort}`).sort();
    expect(open).toEqual(['tcp:3478-3478', 'tcp:443-443', 'tcp:80-80', 'udp:3478-3478', 'udp:443-443', 'udp:49152-49352']);
    expect(rules.some((r) => r.FromPort === 22)).toBe(false);
  });

  it('lets deploys move the site, www and staging to a new box, and tells the boxes and the fleet tool', () => {
    const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
    expect(policies).toContain('"route53:ChangeResourceRecordSetsNormalizedRecordNames":["origin.games.example.com","games.example.com","www.games.example.com","staging.games.example.com"]');
    t.hasResourceProperties('AWS::CodeBuild::Project', { Environment: Match.objectLike({ EnvironmentVariables: Match.arrayWith([{ Name: 'FRONT_DOOR', Type: 'PLAINTEXT', Value: 'direct' }]) }) });
    expect(JSON.stringify(t.findResources('AWS::EC2::LaunchTemplate'))).toContain("'direct' > /etc/games-drawer/deploy.env");
  });
});

describe('the link to GitHub', () => {
  it('is a GitHub connection on its own, waiting to be approved', () => {
    const app = new cdk.App();
    const t = Template.fromStack(new GamesDrawerGitHubStack(app, 'GitHub', { env: { region: 'us-east-2' } }));
    t.hasResourceProperties('AWS::CodeConnections::Connection', { ConnectionName: 'games-drawer-repo', ProviderType: 'GitHub' });
  });

  it('holds the deploy role, already allowed to use the connection when the project is created', () => {
    const app = new cdk.App();
    const t = Template.fromStack(new GamesDrawerGitHubStack(app, 'GitHub', { env: { region: 'us-east-2' } }));
    t.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: { Statement: [Match.objectLike({ Action: 'sts:AssumeRole', Principal: { Service: 'codebuild.amazonaws.com' } })] },
      Policies: [
        {
          PolicyName: 'UseGitHubConnection',
          PolicyDocument: { Statement: [Match.objectLike({ Action: Match.arrayWith(['codeconnections:GetConnection', 'codeconnections:UseConnection']), Resource: { 'Fn::GetAtt': [Match.anyValue(), 'ConnectionArn'] } })] },
        },
      ],
    });
  });
});

describe('first-boot script', () => {
  it('records the domain, bucket, region and shared disk, and installs the deploy command intact', () => {
    const lines = bootScript({ domain: 'games.example.com', bucket: 'bucket-1', region: 'us-east-2', fileSystem: 'fs-123', frontDoor: 'direct' });
    const script = lines.join('\n');
    expect(script).toContain("'games.example.com' 'bucket-1' 'us-east-2' 'fs-123' 'direct' > /etc/games-drawer/deploy.env");
    expect(script).toContain('exec /usr/local/bin/node "$dir/deploy/rollout.mjs"');
    expect(script).not.toContain('\r');
    // The heredoc is quoted, so $variables reach the file unexpanded.
    expect(script).toContain("<<'GAMES_DRAWER_EOF'");
  });
});
