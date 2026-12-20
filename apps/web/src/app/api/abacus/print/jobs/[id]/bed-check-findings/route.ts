/**
 * GET /api/abacus/print/jobs/[id]/bed-check-findings
 *
 * Ownership-gated pass-through of the bed check's findings picture: the plate
 * with each thing the check saw circled and numbered, plus close-ups. The
 * service serves it at `bed-check/findings.jpg` and names it in the job's
 * `bedFindings.pictureRef`; 404 when the check found nothing. Binary body
 * streams through; content-type relays.
 */
import { withAuth } from '@/lib/auth/withAuth'
import { getUserId } from '@/lib/viewer'
import { proxyPassForJob } from '@/lib/abacus/print/proxy'

export const GET = withAuth(async (request, { params }) => {
  const { id } = (await params) as { id: string }
  const userId = await getUserId()
  return proxyPassForJob(request, userId, id, (jobId) => `/jobs/${jobId}/bed-check/findings.jpg`)
})
