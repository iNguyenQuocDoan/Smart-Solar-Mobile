import { useState } from 'react'
import { useOpenJobs, useTechJobs } from '@/hooks/queries'
import { isUpcomingJob } from '@/lib/status'
import { PageHeader, PagedList, QueryState, Screen, StateView, TabBar } from '@/components/ui'
import { TechJobRow } from '@/components/TechJobRow'
import { TechOpenJobRow } from '@/components/TechOpenJobRow'

type Tab = 'open' | 'upcoming' | 'past'

const TAB_LABELS: Record<Tab, string> = { open: 'Chờ nhận', upcoming: 'Đã nhận', past: 'Đã khảo sát' }

export function TechJobsScreen() {
  const open = useOpenJobs()
  const mine = useTechJobs()
  const [picked, setPicked] = useState<Tab | null>(null)
  const openJobs = [...(open.data ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const all = mine.data ?? []
  const upcoming = all.filter(isUpcomingJob).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const past = all.filter((job) => !isUpcomingJob(job)).sort((a, b) => b.startsAt.localeCompare(a.startsAt))
  const canTake = openJobs.filter((job) => job.canAccept).length
  // Mở sẵn mục "Chờ nhận" khi có lịch nhận được
  const tab: Tab = picked ?? (canTake > 0 ? 'open' : 'upcoming')
  const counts: Record<Tab, number> = { open: openJobs.length, upcoming: upcoming.length, past: past.length }
  const query = tab === 'open' ? open : mine
  const shown = tab === 'upcoming' ? upcoming : past

  return (
    <Screen
      refreshing={open.isRefetching || mine.isRefetching}
      onRefresh={() => void Promise.all([open.refetch(), mine.refetch()])}
    >
      <PageHeader title="Khảo sát" alert={canTake ? `${canTake} lịch đang chờ người nhận` : undefined} />
      <TabBar
        tabs={(['open', 'upcoming', 'past'] as const).map((value) => ({
          value,
          label: `${TAB_LABELS[value]} ${counts[value]}`,
        }))}
        value={tab}
        onChange={setPicked}
      />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {query.isPending || query.error ? null : tab === 'open' ? (
        openJobs.length === 0 ? (
          <StateView title="Không có lịch nào đang chờ" />
        ) : (
          <PagedList key="open" items={openJobs} noun="lịch">
            {(rows) =>
              rows.map((job, index) => (
                <TechOpenJobRow key={job.appointmentId} job={job} last={index === rows.length - 1} />
              ))
            }
          </PagedList>
        )
      ) : shown.length === 0 ? (
        <StateView title={tab === 'upcoming' ? 'Chưa có lịch nào cần làm' : 'Chưa có lịch nào đã khảo sát'} />
      ) : (
        <PagedList key={tab} items={shown} noun="lịch">
          {(rows) =>
            rows.map((job, index) => <TechJobRow key={job.appointmentId} job={job} last={index === rows.length - 1} />)
          }
        </PagedList>
      )}
    </Screen>
  )
}
