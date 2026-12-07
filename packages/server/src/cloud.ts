import { awsCredentials } from './aws';
import { CloudWatchPublisher, type MetricsPublisher } from './metrics';
import { CloudWatchLogsSink, problemStreamName, type ProblemSink } from './problems';

/**
 * Where the site's counts, each box's health and the problem feed go: CloudWatch, with the box's
 * own role, only with METRICS=cloudwatch (set on the AWS boxes by deploy/setup.sh). Otherwise (on
 * your own computer, in tests) there's nowhere to send them, so nothing is counted or kept and
 * nothing tries to reach AWS. Throws if METRICS is something else.
 */
export function cloudSenders(
  env: Record<string, string | undefined>,
  o: { slot?: string; release?: string; startedAt?: Date } = {},
): { metrics?: MetricsPublisher; problems?: ProblemSink } {
  const mode = env.METRICS ?? 'off';
  if (mode !== 'cloudwatch' && mode !== 'off') throw new Error('METRICS must be cloudwatch or off.');
  if (mode === 'off') return {};
  const region = env.METRICS_REGION || env.AWS_REGION || 'us-east-2';
  // One set of the role's keys for both (fetched from the box when first needed).
  const credentials = awsCredentials(env);
  return {
    metrics: new CloudWatchPublisher({ region, credentials }),
    problems: new CloudWatchLogsSink({ region, credentials, stream: problemStreamName(o.slot, o.release, o.startedAt) }),
  };
}
