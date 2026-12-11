import { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FormField, Note, Suggestions, TextBox } from '@/components/form'
import { Callout } from '@/components/quotation/QuotationContent'
import { Button, IconButton, SCREEN_PADDING } from '@/components/ui'
import { useProposeSchedule, useScheduleAvailability } from '@/hooks/techJob'
import type { InstallationScheduleView } from '@/lib/api/types'
import { addDays, formatDay, todayVn } from '@/lib/format'
import {
  durationError,
  SCHEDULE_NOTE_MAX,
  scheduleBody,
  scheduleErrorMessage,
  scheduleFormErrors,
  scheduleWhen,
  slotReasonText,
  slotToForm,
  type ScheduleErrors,
  type ScheduleForm as Form,
} from '@/lib/schedule/rules'
import { useAppTheme } from '@/theme/theme'

// Ghi hoặc đổi ngày thi công đã thống nhất trực tiếp với khách. Xem khung trống của mình rồi chọn, hoặc tự chọn ngày, gõ giờ. Lịch
// chỉ là dự kiến, không giữ chỗ; hệ thống xác nhận khi hợp đồng đã ký xong. Đổi lịch đang có thì bắt buộc lý do. Như
// ScheduleDialog.tsx của web (phía kỹ thuật viên)

/** Hẹn trước tối đa khoảng 3 tháng; backend còn kiểm giới hạn của quản trị */
const MAX_AHEAD_DAYS = 90
/** Khoảng ngày xem khung trống một lần */
const SLOT_RANGE_DAYS = 14

function DayStepper({
  value,
  min,
  disabled,
  onChange,
}: {
  value: string
  min: string
  disabled?: boolean
  onChange: (date: string) => void
}) {
  const theme = useAppTheme()
  const max = addDays(todayVn(), MAX_AHEAD_DAYS)
  return (
    <View style={[styles.stepper, { borderColor: theme.border, backgroundColor: theme.surface }]}>
      <IconButton
        label="Ngày trước"
        icon="chevron-back"
        disabled={disabled || value <= min}
        onPress={() => onChange(addDays(value, -1))}
      />
      <Text style={[styles.stepperText, { color: theme.text }]} accessibilityLiveRegion="polite">
        {formatDay(value)}
      </Text>
      <IconButton
        label="Ngày sau"
        icon="chevron-forward"
        disabled={disabled || value >= max}
        onPress={() => onChange(addDays(value, 1))}
      />
    </View>
  )
}

/** Khung trống của chính mình (giờ làm, lịch nghỉ, khu vực, việc khác). Chọn một khung thì đổ vào các ô ngày giờ bên dưới */
function FreeSlots({
  contractId,
  disabled,
  onPick,
}: {
  contractId: string
  disabled: boolean
  onPick: (slot: { startsAt: string; endsAt: string }) => void
}) {
  const theme = useAppTheme()
  const today = todayVn()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(() => addDays(today, 1))
  const [days, setDays] = useState(1)
  const [args, setArgs] = useState<{ from: string; to: string; durationDays: number } | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const availability = useScheduleAvailability(contractId, args)
  const problem = durationError(days)

  if (!open)
    return (
      <Button
        label="Xem khung trống của bạn"
        icon="calendar-outline"
        variant="secondary"
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
    )

  return (
    <View style={[styles.slots, { borderColor: theme.border }]}>
      <Text style={[styles.heading, { color: theme.text }]}>Khung trống của bạn</Text>
      <FormField label={`Bắt đầu từ ngày (xem ${SLOT_RANGE_DAYS} ngày)`}>
        <DayStepper value={from} min={today} disabled={disabled} onChange={setFrom} />
      </FormField>
      <FormField label="Thi công trong" error={problem ?? undefined}>
        <View style={[styles.stepper, { borderColor: theme.border, backgroundColor: theme.surface }]}>
          <IconButton
            label="Bớt một ngày"
            icon="remove"
            disabled={disabled || days <= 1}
            onPress={() => setDays(days - 1)}
          />
          <Text style={[styles.stepperText, { color: theme.text }]}>{days} ngày</Text>
          <IconButton
            label="Thêm một ngày"
            icon="add"
            disabled={disabled || days >= 60}
            onPress={() => setDays(days + 1)}
          />
        </View>
      </FormField>
      <Button
        label="Xem khung trống"
        icon="search"
        loading={availability.isFetching}
        disabled={disabled || Boolean(problem)}
        onPress={() => {
          setPicked(null)
          setArgs({ from, to: addDays(from, SLOT_RANGE_DAYS - 1), durationDays: days })
        }}
      />
      {args && availability.isError ? <Note tone="danger">{scheduleErrorMessage(availability.error)}</Note> : null}
      {args && availability.data?.length === 0 ? <Note>Không có ngày làm việc nào trong khoảng này.</Note> : null}
      {availability.data?.map((slot, i) => (
        <View
          key={slot.startsAt}
          style={[styles.slot, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}
        >
          <View style={styles.fill}>
            <Text style={[styles.body, { color: slot.available ? theme.text : theme.textMuted }]}>
              {scheduleWhen(slot)}
            </Text>
            {!slot.available ? (
              <Text style={[styles.meta, { color: theme.textMuted }]}>{slotReasonText(slot.reason)}</Text>
            ) : null}
          </View>
          {slot.available ? (
            <Button
              label={picked === slot.startsAt ? 'Đã chọn' : 'Chọn'}
              icon={picked === slot.startsAt ? 'checkmark' : undefined}
              variant={picked === slot.startsAt ? 'primary' : 'secondary'}
              compact
              disabled={disabled}
              onPress={() => {
                setPicked(slot.startsAt)
                onPick(slot)
              }}
            />
          ) : null}
        </View>
      ))}
    </View>
  )
}

function initialForm(): Form {
  const date = addDays(todayVn(), 3)
  return { date, startTime: '08:00', endDate: date, endTime: '17:00', agreementNote: '', reason: '' }
}

export function ScheduleFormSheet({
  contractId,
  contractNumber,
  live,
  onClose,
  onSaved,
}: {
  contractId: string
  contractNumber: string
  /** Lịch đang hiệu lực; null là ghi lần đầu */
  live: InstallationScheduleView | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const theme = useAppTheme()
  const propose = useProposeSchedule()
  const [form, setForm] = useState<Form>(initialForm)
  const [errors, setErrors] = useState<ScheduleErrors>({})
  const [error, setError] = useState<string | null>(null)
  const busy = propose.isPending
  const today = todayVn()
  const set = (patch: Partial<Form>) => {
    setForm((f) => ({ ...f, ...patch }))
    setErrors((e) => {
      const next = { ...e }
      for (const key of Object.keys(patch)) delete next[key as keyof Form]
      return next
    })
  }

  async function submit() {
    setError(null)
    const found = scheduleFormErrors(form, live !== null)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    try {
      const view = await propose.mutateAsync({ contractId, body: scheduleBody(form, live) })
      onSaved(
        view.status === 'CONFIRMED'
          ? 'Đã ghi lịch và xác nhận.'
          : view.status === 'RESCHEDULE_REQUIRED'
            ? 'Đã ghi lịch nhưng chưa xác nhận được; xem lý do ở lịch.'
            : view.awaitingContractSignature
              ? 'Đã ghi lịch dự kiến. Lịch được xác nhận tự động khi hợp đồng đã ký xong.'
              : 'Đã ghi lịch dự kiến. Hệ thống đang xác nhận.',
      )
    } catch (e) {
      setError(scheduleErrorMessage(e))
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={() => {
        if (!busy) onClose()
      }}>
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.fill}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              {live ? 'Đổi ngày thi công' : 'Hẹn ngày thi công'}
            </Text>
            <Text style={[styles.meta, { color: theme.textMuted }]}>Hợp đồng {contractNumber}</Text>
          </View>
          <IconButton label="Đóng" icon="close" disabled={busy} onPress={onClose} />
        </View>
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {live ? (
              <Text style={[styles.body, { color: theme.textMuted }]}>Lịch đang có: {scheduleWhen(live)}.</Text>
            ) : null}
            {live?.customerChangeRequestNote ? (
              <Callout tone="warning" title="Khách xin đổi ngày">
                {live.customerChangeRequestNote}
              </Callout>
            ) : null}

            <FreeSlots contractId={contractId} disabled={busy} onPick={(slot) => set(slotToForm(slot))} />

            <FormField label="Ngày bắt đầu" required error={errors.date}>
              <DayStepper
                value={form.date}
                min={today}
                disabled={busy}
                onChange={(date) => set({ date, endDate: form.endDate < date ? date : form.endDate })}
              />
            </FormField>
            <FormField label="Giờ bắt đầu" required error={errors.startTime}>
              <TextBox
                label="Giờ bắt đầu"
                value={form.startTime}
                placeholder="08:00"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                editable={!busy}
                invalid={Boolean(errors.startTime)}
                onChangeText={(startTime) => set({ startTime })}
              />
              <Suggestions
                options={['07:00', '08:00', '13:00']}
                value={form.startTime}
                disabled={busy}
                onPick={(startTime) => set({ startTime })}
              />
            </FormField>
            <FormField label="Ngày kết thúc" required error={errors.endDate}>
              <DayStepper
                value={form.endDate}
                min={form.date}
                disabled={busy}
                onChange={(endDate) => set({ endDate })}
              />
            </FormField>
            <FormField label="Giờ kết thúc" required error={errors.endTime}>
              <TextBox
                label="Giờ kết thúc"
                value={form.endTime}
                placeholder="17:00"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                editable={!busy}
                invalid={Boolean(errors.endTime)}
                onChangeText={(endTime) => set({ endTime })}
              />
              <Suggestions
                options={['11:00', '12:00', '17:00']}
                value={form.endTime}
                disabled={busy}
                onPick={(endTime) => set({ endTime })}
              />
            </FormField>

            <FormField
              label="Khách đồng ý thế nào"
              required
              error={errors.agreementNote}
              hint="Ví dụ: Khách đồng ý trực tiếp tại công trình lúc 15:00 ngày 02/12."
            >
              <TextBox
                label="Khách đồng ý thế nào"
                multiline
                value={form.agreementNote}
                maxLength={SCHEDULE_NOTE_MAX}
                editable={!busy}
                invalid={Boolean(errors.agreementNote)}
                onChangeText={(agreementNote) => set({ agreementNote })}
              />
            </FormField>
            {live ? (
              <FormField label="Lý do đổi ngày" required error={errors.reason}>
                <TextBox
                  label="Lý do đổi ngày"
                  multiline
                  value={form.reason}
                  maxLength={SCHEDULE_NOTE_MAX}
                  editable={!busy}
                  invalid={Boolean(errors.reason)}
                  onChangeText={(reason) => set({ reason })}
                />
              </FormField>
            ) : null}

            <Note>
              Lịch chỉ là dự kiến và chưa giữ chỗ. Hệ thống xác nhận khi hợp đồng sẵn sàng thi công: đã nhận 30% và
              hợp đồng đã ký xong, trong app hoặc trên giấy (không cần trả đủ).
            </Note>
            {error ? <Note tone="danger">{error}</Note> : null}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            <Button label="Đóng" variant="secondary" disabled={busy} onPress={onClose} />
            <View style={styles.fill}>
              <Button
                label={live ? 'Lưu ngày mới' : 'Ghi lịch'}
                icon="calendar-outline"
                loading={busy}
                onPress={() => void submit()}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: SCREEN_PADDING,
    paddingRight: SCREEN_PADDING - 8,
    paddingTop: 8,
  },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  heading: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
  content: { paddingHorizontal: SCREEN_PADDING, paddingTop: 8, paddingBottom: 24, gap: 16 },
  stepper: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperText: { flex: 1, textAlign: 'center', fontSize: 15, lineHeight: 21, fontWeight: '600' },
  slots: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, padding: 12, gap: 12 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  footer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 8,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
