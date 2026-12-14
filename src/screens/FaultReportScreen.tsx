import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { PhotoButtons, pickPhotos } from '@/components/Photos'
import {
  BackButton,
  Button,
  ChoiceGroup,
  Field,
  IconButton,
  PageHeader,
  Panel,
  QueryState,
  Screen,
  SectionTitle,
  StateView,
} from '@/components/ui'
import { keys, useMyProjects, useWarranty } from '@/hooks/queries'
import type { PickedImage } from '@/lib/api/files'
import { serviceRequestService } from '@/lib/api/services'
import { assetTypeLabel, projectTitle } from '@/lib/installation'
import { DESCRIPTION_MAX, DISASTERS, MAX_FAULT_PHOTOS, faultError, incidentAt } from '@/lib/serviceRequest'
import { useAppTheme } from '@/theme/theme'

// Khách báo lỗi một công trình đã bàn giao: mô tả, thiết bị nghi bị lỗi và ảnh không bắt buộc. Smart Solar xếp kỹ thuật viên
// tới kiểm tra rồi xét lỗi nào được bảo hành

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Vui lòng thử lại.')

export function FaultReportScreen() {
  const theme = useAppTheme()
  const router = useRouter()
  const client = useQueryClient()
  const params = useLocalSearchParams<{ projectId?: string }>()
  const projects = useMyProjects()
  const handed = (projects.data ?? []).filter((p) => p.handoverAt && p.status !== 'CANCELLED')
  const [picked, setPicked] = useState(params.projectId ?? '')
  const projectId = picked || (handed.length === 1 ? (handed[0]?.projectId ?? '') : '')
  const warranty = useWarranty(projectId)
  const [description, setDescription] = useState('')
  const [assetId, setAssetId] = useState('')
  const [disaster, setDisaster] = useState('')
  const [incidentDate, setIncidentDate] = useState('')
  const [incidentTime, setIncidentTime] = useState('')
  const [photos, setPhotos] = useState<PickedImage[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function addPhotos(source: 'camera' | 'library') {
    setError('')
    try {
      const more = await pickPhotos(source)
      setPhotos((all) => [...all, ...more].slice(0, MAX_FAULT_PHOTOS))
    } catch (e) {
      setError(errorText(e))
    }
  }

  async function submit() {
    const problem = faultError({ projectId, description })
    if (problem) return setError(problem)
    const incident = disaster ? incidentAt(incidentDate, incidentTime, Date.now()) : null
    if (disaster && !incident) return setError('Ghi ngày xảy ra dạng 05/09/2026, không sau hôm nay.')
    setError('')
    setSending(true)
    try {
      const created = await serviceRequestService.createFault({
        projectId,
        description: description.trim(),
        suspectedAssetId: assetId || null,
        disasterType: disaster || null,
        incidentOccurredAt: incident,
        photos,
      })
      await client.invalidateQueries({ queryKey: keys.serviceRequests })
      router.replace({ pathname: '/customer/service/[id]', params: { id: created.requestId } })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSending(false)
    }
  }

  const assets = (warranty.data?.assets ?? []).filter((a) => a.status === 'ACTIVE')
  return (
    <Screen>
      <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer/service'))} />
      <PageHeader title="Báo lỗi" />
      <QueryState loading={projects.isPending} error={projects.error} onRetry={() => void projects.refetch()} />
      {projects.isSuccess && handed.length === 0 ? <StateView title="Chưa có công trình nào đã bàn giao" /> : null}
      {handed.length > 0 ? (
        <Panel>
          {handed.length > 1 ? (
            <ChoiceGroup
              label="Công trình"
              value={projectId || null}
              options={handed.map((p) => ({ value: p.projectId, label: projectTitle(p.projectId) }))}
              disabled={sending}
              onChange={(value) => {
                setPicked(value)
                setAssetId('')
              }}
            />
          ) : (
            <SectionTitle>{projectTitle(projectId)}</SectionTitle>
          )}
          <Field
            label="Lỗi bạn thấy"
            placeholder="Vd: biến tần báo lỗi đỏ, sản lượng giảm từ hôm qua"
            value={description}
            onChangeText={(value) => {
              setDescription(value)
              setError('')
            }}
            multiline
            maxLength={DESCRIPTION_MAX}
            editable={!sending}
          />
          {assets.length > 0 ? (
            <ChoiceGroup
              label="Thiết bị nghi bị lỗi (không bắt buộc)"
              value={assetId || null}
              options={assets.map((a) => ({
                value: a.assetId,
                label: `${assetTypeLabel(a.assetType)} ${a.model}${a.serialNumber ? `, serial ${a.serialNumber}` : `, lô ${a.quantity}${a.positionCode ? ` ${a.positionCode}` : ''}`}`,
              }))}
              disabled={sending}
              onChange={(value) => setAssetId(value === assetId ? '' : value)}
            />
          ) : null}
          <ChoiceGroup
            label="Hỏng do thiên tai (không bắt buộc)"
            value={disaster || null}
            options={Object.entries(DISASTERS).map(([value, label]) => ({ value, label }))}
            disabled={sending}
            onChange={(value) => {
              setDisaster(value === disaster ? '' : value)
              setError('')
            }}
          />
          {disaster ? (
            <>
              <Field
                label="Ngày xảy ra"
                placeholder="05/09/2026"
                hint="Hệ thống tự xét hỗ trợ theo gói bảo vệ thiên tai sau khi kỹ thuật viên kiểm tra, dựa vào ngày này."
                value={incidentDate}
                onChangeText={(value) => {
                  setIncidentDate(value)
                  setError('')
                }}
                keyboardType="numbers-and-punctuation"
                maxLength={10}
                editable={!sending}
              />
              <Field
                label="Giờ xảy ra (không bắt buộc)"
                placeholder="14:30"
                value={incidentTime}
                onChangeText={setIncidentTime}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                editable={!sending}
              />
            </>
          ) : null}
          <SectionTitle detail={`${photos.length}/${MAX_FAULT_PHOTOS} ảnh, không bắt buộc`}>Ảnh</SectionTitle>
          <PhotoButtons
            disabled={sending || photos.length >= MAX_FAULT_PHOTOS}
            onPick={(source) => void addPhotos(source)}
          />
          {photos.map((photo, i) => (
            <View key={photo.uri} style={styles.photo}>
              <Text style={[styles.meta, { color: theme.text }]} numberOfLines={1}>
                {photo.fileName ?? `Ảnh ${i + 1}`}
              </Text>
              <IconButton
                label={`Bỏ ảnh ${i + 1}`}
                icon="trash-outline"
                onPress={() => setPhotos((all) => all.filter((x) => x.uri !== photo.uri))}
              />
            </View>
          ))}
          {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
          <Button label="Gửi báo lỗi" icon="send-outline" loading={sending} onPress={() => void submit()} />
        </Panel>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  meta: { flex: 1, fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  photo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})
