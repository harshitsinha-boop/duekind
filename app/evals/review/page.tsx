import { reviewLocked, reviewNeedsPasscode, reviewSet } from '@/lib/duekind/review';
import { ReviewClient } from './ReviewClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hand-check ten transcripts' };

export default async function ReviewPage() {
  const initial = await reviewSet().catch(() => []);
  return <ReviewClient initial={initial} needsPasscode={reviewNeedsPasscode()} locked={reviewLocked()} />;
}
