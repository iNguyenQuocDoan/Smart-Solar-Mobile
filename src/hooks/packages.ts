import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { AppState } from 'react-native'
import { useAuth } from '@/contexts/AuthContext'
import { packageService } from '@/lib/api/services'
import type { PackagePurchaseRequest } from '@/lib/api/types'
import { isPayableAttempt, kindCatalog, paymentPollMs, type SellableKind } from '@/lib/packages/rules'
import { pollWithBackoff } from '@/lib/payment/rules'

// Gói theo tấm pin mua riêng của khách (luồng 4): bảo vệ thiên tai và gia hạn bảo hành. Như hooks/useCustomerAfterSales.ts của web. Khoá cache gắn với tài khoản đang
// đăng nhập; chỉ gọi khi phiên là khách (kỹ thuật viên không bao giờ gọi API của khách). Đăng xuất thì _layout xoá toàn bộ cache

const packageKeys = (userId: string) => {
  const all = ['customer', userId, 'disaster-packages'] as const
  return {
    all,
    /** Danh mục theo loại gói: mỗi loại một khoá để hai danh mục không ghi đè nhau */
    catalog: (kind: SellableKind) => [...all, 'catalog', kind] as const,
    contracts: [...all, 'contracts'] as const,
    coverageAll: [...all, 'panel-coverage'] as const,
    coverage: (contractId: string) => [...all, 'panel-coverage', contractId] as const,
    subscriptions: [...all, 'subscriptions'] as const,
    payment: (attemptId: string) => [...all, 'payment', attemptId] as const,
  }
}

function useCustomerScope() {
  const { session } = useAuth()
  const customer = session?.role === 'customer' ? session.userId : null
  const keys = useMemo(() => packageKeys(customer ?? 'none'), [customer])
  return { keys, enabled: customer !== null }
}

/** Gói đang bán của một loại (backend chỉ trả gói isActive của loại đó; máy lọc lại đúng loại) */
export function usePackageCatalog(kind: SellableKind) {
  const { keys, enabled } = useCustomerScope()
  return useQuery({
    queryKey: keys.catalog(kind),
    queryFn: () => packageService.list(kind),
    select: (list: Awaited<ReturnType<typeof packageService.list>>) => kindCatalog(kind, list),
    enabled,
  })
}

export function useMyContracts({ enabled = true }: { enabled?: boolean } = {}) {
  const scope = useCustomerScope()
  return useQuery({
    queryKey: scope.keys.contracts,
    queryFn: packageService.contracts,
    enabled: scope.enabled && enabled,
  })
}

/** Tấm pin của công trình và số tấm còn mua được; đọc mới mỗi lần mở màn mua / gia hạn */
export function usePanelCoverage(contractId: string | null | undefined) {
  const { keys, enabled } = useCustomerScope()
  return useQuery({
    queryKey: keys.coverage(contractId ?? ''),
    queryFn: () => packageService.panelCoverage(contractId!),
    enabled: enabled && Boolean(contractId),
    staleTime: 0,
  })
}

/** Gói đã mua; tự tải lại để đơn chờ thanh toán / chờ duyệt cập nhật */
export function useSubscriptions() {
  const { keys, enabled } = useCustomerScope()
  return useQuery({
    queryKey: keys.subscriptions,
    queryFn: packageService.subscriptions,
    enabled,
    refetchInterval: 60_000,
  })
}

/** Đặt mua (hoặc gia hạn): chỉ tạo đơn chờ trả; xong thì tải lại gói của tôi và tấm pin */
export function usePurchasePackage() {
  const client = useQueryClient()
  const { keys } = useCustomerScope()
  return useMutation({
    mutationFn: (body: PackagePurchaseRequest) => packageService.purchase(body),
    onSuccess: (result) => client.setQueryData(keys.payment(result.checkout.paymentAttemptId), result.checkout),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.subscriptions }),
        client.invalidateQueries({ queryKey: keys.coverageAll }),
      ]),
  })
}

export function useCancelSubscription() {
  const client = useQueryClient()
  const { keys } = useCustomerScope()
  return useMutation({
    mutationFn: ({ subscriptionId, reason }: { subscriptionId: string; reason: string }) =>
      packageService.cancel(subscriptionId, reason),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.subscriptions }),
        client.invalidateQueries({ queryKey: keys.coverageAll }),
        client.invalidateQueries({ queryKey: [...keys.all, 'payment'] }),
      ]),
  })
}

/**
 * Một lần thanh toán, đọc từ backend (backend đối soát với PayOS khi link còn mở). Hỏi lại khi còn trả được; quay lại app (sau khi
 * trả trên trang PayOS hoặc app ngân hàng) thì hỏi lại ngay. Chỉ coi là đã trả khi backend báo PAID; xong thì tải lại gói của tôi
 */
export function usePackagePayment(attemptId: string | null | undefined) {
  const client = useQueryClient()
  const { keys, enabled } = useCustomerScope()
  const query = useQuery({
    queryKey: keys.payment(attemptId ?? ''),
    queryFn: () => packageService.payment(attemptId!),
    enabled: enabled && Boolean(attemptId),
    staleTime: 0,
    refetchInterval: (q) => pollWithBackoff(paymentPollMs(q.state.data), q.state.error),
  })
  const { refetch } = query
  const status = query.data?.status
  const settled = status !== undefined && !isPayableAttempt(status)

  useEffect(() => {
    if (!enabled || !attemptId) return
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refetch()
    })
    return () => sub.remove()
  }, [attemptId, enabled, refetch])

  useEffect(() => {
    if (!settled) return
    void client.invalidateQueries({ queryKey: keys.subscriptions })
    void client.invalidateQueries({ queryKey: keys.coverageAll })
  }, [client, keys, settled, status])

  return query
}
