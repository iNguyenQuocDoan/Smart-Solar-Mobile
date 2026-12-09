import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter, type Href } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ListRow, PageHeader, PagedList, QueryState, Screen, StateView, StatusText, TabBar } from '@/components/ui'
import { useVisits } from '@/hooks/queries'
import type { AfterSalesVisit } from '@/lib/api/types'
import { VISIT_PURPOSES, awaitsAnswer, visitGroup, visitStatus, type VisitGroup } from '@/lib/afterSalesVisit'
import { dateOf, formatShortDate, formatTimeRange } from '@/lib/format'
import { useAppTheme } from '@/theme/theme'

const TABS: { value: VisitGroup; label: string }[] = [
  { value: 'pending', label: 'Chờ nhận' },
  { value: 'active', label: 'Đã nhận' },
  { value: 'done', label: 'Đã xong' },
]

export function TechVisitsScreen() {
  const query = useVisits()
  const [picked, setPicked] = useState<VisitGroup | null>(null)
  const all = [...(query.data ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const groups: Record<VisitGroup, AfterSalesVisit[]> = { pending: [], active: [], done: [] }
  for (const visit of all) groups[visitGroup(visit)].push(visit)
  groups.done.reverse()
  const tab = picked ?? (groups.pending.length > 0 ? 'pending' : 'active')
  const waiting = all.filter(awaitsAnswer).length
  const shown = groups[tab]

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader title="Bảo hành" alert={waiting ? `${waiting} buổi hẹn chờ bạn nhận` : undefined} />
      <TabBar
        tabs={TABS.map((t) => ({ value: t.value, label: `${t.label} ${groups[t.value].length}` }))}
        value={tab}
        onChange={setPicked}
      />
      <QueryState loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      {query.isSuccess && shown.length === 0 ? (
        <StateView
          title={
            tab === 'pending'
              ? 'Không có buổi hẹn nào chờ bạn nhận'
              : tab === 'active'
                ? 'Chưa có buổi hẹn nào cần làm'
                : 'Chưa có buổi hẹn đã xong'
          }
        />
      ) : null}
      {shown.length > 0 ? (
        <PagedList key={tab} items={shown} noun="buổi hẹn">
          {(rows) =>
            rows.map((visit, i) => <VisitRow key={visit.visitId} visit={visit} last={i === rows.length - 1} />)
          }
        </PagedList>
      ) : null}
    </Screen>
  )
}

function VisitRow({ visit, last }: { visit: AfterSalesVisit; last: boolean }) {
  const theme = useAppTheme()
  const router = useRouter()
  const status = visitStatus(visit)
  const title = `${VISIT_PURPOSES[visit.purpose] ?? 'Buổi hẹn'} ${visit.requestNumber}`
  return (
    <ListRow
      accessibilityLabel={`Xem buổi hẹn ${title}`}
      onPress={() => router.push({ pathname: '/tech/visit/[id]', params: { id: visit.visitId } } as Href)}
      last={last}
    >
      <View style={styles.timeBlock}>
        <Text style={[styles.time, { color: theme.text }]}>{formatTimeRange(visit.startsAt, visit.endsAt)}</Text>
        <Text style={[styles.day, { color: theme.textMuted }]}>{formatShortDate(dateOf(visit.startsAt))}</Text>
      </View>
      <View style={styles.copy}>
        <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.address, { color: theme.textMuted }]} numberOfLines={1}>
          {visit.siteAddress || visit.description}
        </Text>
        <StatusText tone={status.tone}>{status.label}</StatusText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.textSubtle} />
    </ListRow>
  )
}

const styles = StyleSheet.create({
  timeBlock: { flexShrink: 0, alignSelf: 'flex-start', gap: 1 },
  time: { fontSize: 14, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  day: { fontSize: 12, lineHeight: 16 },
  copy: { flex: 1, gap: 1 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  address: { fontSize: 13, lineHeight: 18 },
})
