import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Pencil,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { Pagination } from './Pagination.tsx';
import { BottomSheet } from './ui/BottomSheet.tsx';
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD,
  Chip,
  ChipScroller,
  FIELD_BASE,
  SegmentedControl,
  SelectField,
} from './ui/controls.tsx';
import { useConfirm } from './ui/ConfirmDialog.tsx';
import { StatGrid } from './ui/StatGrid.tsx';
import { usePagination } from '../hooks/usePagination.ts';
import { todayIso, formatIsoDisplay } from '../lib/dateUtils.ts';
import { formatUsd } from '../lib/format.ts';
import type {
  AccountSnapshotRecord,
  CashFlowEventRecord,
  CashFlowEventStatus,
  CashFlowEventType,
  TradingAccountRecord,
} from '../shared/types.ts';

export interface CashFlowFormInput {
  accountId: string;
  type: CashFlowEventType;
  amount: string;
  occurredDate: string;
  method: string;
  note: string;
}

export interface CashFlowUpdateFormInput {
  type: CashFlowEventType;
  amount: string;
  occurredDate: string;
  method: string;
  note: string;
  status: CashFlowEventStatus;
}

interface WalletViewProps {
  accounts: TradingAccountRecord[];
  cashFlowEvents: CashFlowEventRecord[];
  snapshots: AccountSnapshotRecord[];
  onCreate: (input: CashFlowFormInput) => Promise<boolean>;
  onUpdate: (id: string, input: CashFlowUpdateFormInput) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}

const PAGE_SIZE = 15;

type StatusTab = 'all' | 'pending_review' | 'confirmed' | 'dismissed';

const STATUS_LABEL: Record<CashFlowEventStatus, string> = {
  pending_review: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  dismissed: 'Đã bỏ qua',
};

function emptyForm(accountId: string): CashFlowFormInput {
  return { accountId, type: 'deposit', amount: '', occurredDate: todayIso(), method: '', note: '' };
}

export const WalletView: React.FC<WalletViewProps> = ({
  accounts,
  cashFlowEvents,
  snapshots,
  onCreate,
  onUpdate,
  onDelete,
}) => {
  const confirm = useConfirm();
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<CashFlowEventRecord | null>(null);
  const [form, setForm] = useState<CashFlowFormInput>(() => emptyForm(accounts[0]?.id ?? ''));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const scopedEvents = useMemo(
    () => cashFlowEvents.filter((c) => accountFilter === 'ALL' || c.accountId === accountFilter),
    [cashFlowEvents, accountFilter],
  );

  const pendingEvents = useMemo(
    () => scopedEvents.filter((c) => c.status === 'pending_review'),
    [scopedEvents],
  );

  const visibleEvents = useMemo(() => {
    if (statusTab === 'all') return scopedEvents.filter((c) => c.status !== 'dismissed');
    return scopedEvents.filter((c) => c.status === statusTab);
  }, [scopedEvents, statusTab]);

  const pagination = usePagination(visibleEvents, PAGE_SIZE, `${accountFilter}:${statusTab}`);

  // Tổng quan: chỉ tính các giao dịch chưa bị bỏ qua (chờ xác nhận vẫn là tiền thật, chỉ chưa ghi chú đầy đủ).
  const summary = useMemo(() => {
    const counted = scopedEvents.filter((c) => c.status !== 'dismissed');
    const totalDeposit = counted
      .filter((c) => c.type === 'deposit')
      .reduce((acc, c) => acc + Number(c.amount), 0);
    const totalWithdrawal = counted
      .filter((c) => c.type === 'withdrawal')
      .reduce((acc, c) => acc + Number(c.amount), 0);
    const netInvested = totalDeposit - totalWithdrawal;

    // Equity hiện tại: lấy mốc báo cáo mới nhất của (các) tài khoản đang xem.
    const relevantSnapshots = snapshots.filter(
      (s) => accountFilter === 'ALL' || s.accountId === accountFilter,
    );
    const latestByAccount = new Map<string, AccountSnapshotRecord>();
    for (const s of relevantSnapshots) {
      const prev = latestByAccount.get(s.accountId);
      if (!prev || s.reportTimestampRaw > prev.reportTimestampRaw) latestByAccount.set(s.accountId, s);
    }
    const currentEquity = Array.from(latestByAccount.values()).reduce((acc, s) => acc + Number(s.equity), 0);
    const hasEquity = latestByAccount.size > 0;

    return { totalDeposit, totalWithdrawal, netInvested, currentEquity, hasEquity };
  }, [scopedEvents, snapshots, accountFilter]);

  const accountLabel = (accountId: string) =>
    accounts.find((a) => a.id === accountId)?.label ?? accountId;

  const openCreateForm = () => {
    setEditing(null);
    setForm(emptyForm(accountFilter !== 'ALL' ? accountFilter : accounts[0]?.id ?? ''));
    setFormError(null);
    setSheetOpen(true);
  };

  const openEditForm = (event: CashFlowEventRecord) => {
    setEditing(event);
    setForm({
      accountId: event.accountId,
      type: event.type,
      amount: event.amount,
      occurredDate: event.occurredDate,
      method: event.method,
      note: event.note,
    });
    setFormError(null);
    setSheetOpen(true);
  };

  const closeForm = () => {
    if (saving) return;
    setSheetOpen(false);
    setEditing(null);
  };

  const validate = (): string | null => {
    if (!editing && !form.accountId) return 'Vui lòng chọn tài khoản.';
    if (!form.occurredDate) return 'Vui lòng chọn ngày.';
    const amountNum = Number(form.amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) return 'Số tiền phải lớn hơn 0.';
    return null;
  };

  const handleSave = async (status: CashFlowEventStatus) => {
    const err = validate();
    if (err) {
      setFormError(err);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      let ok: boolean;
      if (editing) {
        ok = await onUpdate(editing.id, {
          type: form.type,
          amount: form.amount,
          occurredDate: form.occurredDate,
          method: form.method,
          note: form.note,
          status,
        });
      } else {
        ok = await onCreate(form);
      }
      if (ok) {
        setSheetOpen(false);
        setEditing(null);
      } else {
        setFormError('Không thể lưu giao dịch. Vui lòng thử lại.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (event: CashFlowEventRecord) => {
    const ok = await confirm({
      title: 'Xóa giao dịch này?',
      message: `${event.type === 'deposit' ? 'Nạp' : 'Rút'} ${formatUsd(event.amount, false)} ngày ${formatIsoDisplay(event.occurredDate)} sẽ bị xóa khỏi Ví.`,
      confirmLabel: 'Xóa giao dịch',
    });
    if (!ok) return;
    await onDelete(event.id);
  };

  const quickDismiss = async (event: CashFlowEventRecord) => {
    await onUpdate(event.id, {
      type: event.type,
      amount: event.amount,
      occurredDate: event.occurredDate,
      method: event.method,
      note: event.note,
      status: 'dismissed',
    });
  };

  const quickConfirm = async (event: CashFlowEventRecord) => {
    await onUpdate(event.id, {
      type: event.type,
      amount: event.amount,
      occurredDate: event.occurredDate,
      method: event.method,
      note: event.note,
      status: 'confirmed',
    });
  };

  return (
    <div className="space-y-5">
      {/* Banner giao dịch tự động phát hiện, chờ xác nhận */}
      {pendingEvents.length > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border border-[#E8A23D]/40 bg-[#E8A23D]/10 px-4 py-3 text-sm dark:border-[#E8A23D]/30">
          <Wallet className="h-4.5 w-4.5 shrink-0 text-[#B5790A] dark:text-[#E8A23D]" />
          <p className="min-w-0 flex-1 text-[#7A5206] dark:text-[#E8A23D]">
            Phát hiện <strong>{pendingEvents.length}</strong> giao dịch nạp/rút từ báo cáo Vantage chưa được xác nhận.
          </p>
          <button
            type="button"
            onClick={() => setStatusTab('pending_review')}
            className="shrink-0 whitespace-nowrap text-xs font-bold text-[#B5790A] underline dark:text-[#E8A23D]"
          >
            Xem ngay
          </button>
        </div>
      )}

      {/* Tổng quan */}
      <StatGrid
        items={[
          { label: 'Tổng đã nạp', value: formatUsd(summary.totalDeposit, false), valueClassName: 'text-win' },
          { label: 'Tổng đã rút', value: formatUsd(summary.totalWithdrawal, false) },
          {
            label: 'Vốn ròng đang bỏ vào',
            value: formatUsd(summary.netInvested, false),
            wide: !summary.hasEquity,
          },
          ...(summary.hasEquity
            ? [
                {
                  label: 'Equity hiện tại',
                  value: formatUsd(summary.currentEquity, false),
                },
              ]
            : []),
        ]}
      />

      {/* Bộ lọc */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ChipScroller>
          <Chip active={statusTab === 'all'} onClick={() => setStatusTab('all')}>
            Tất cả
          </Chip>
          <Chip active={statusTab === 'pending_review'} onClick={() => setStatusTab('pending_review')}>
            Chờ xác nhận{pendingEvents.length > 0 ? ` (${pendingEvents.length})` : ''}
          </Chip>
          <Chip active={statusTab === 'confirmed'} onClick={() => setStatusTab('confirmed')}>
            Đã xác nhận
          </Chip>
          <Chip active={statusTab === 'dismissed'} onClick={() => setStatusTab('dismissed')}>
            Đã bỏ qua
          </Chip>
        </ChipScroller>

        <div className="flex items-center gap-2">
          {accounts.length > 1 && (
            <SelectField
              compact
              wrapperClassName="w-44 shrink-0"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              aria-label="Lọc theo tài khoản"
            >
              <option value="ALL">Tất cả tài khoản</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </SelectField>
          )}
          <button type="button" onClick={openCreateForm} className={`${BTN_PRIMARY} shrink-0`}>
            <Plus className="h-4 w-4" />
            Thêm giao dịch
          </button>
        </div>
      </div>

      {/* Danh sách */}
      {visibleEvents.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-12 text-center`}>
          <Wallet className="h-8 w-8 text-[#8A877E]" />
          <p className="text-sm font-semibold text-[#55534D] dark:text-[#C2BFB6]">
            Chưa có giao dịch nạp/rút nào ở mục này.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {pagination.pageItems.map((event) => {
            const isDeposit = event.type === 'deposit';
            return (
              <div key={event.id} className={`${CARD} flex items-start gap-3 p-3.5`}>
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    isDeposit
                      ? 'bg-[#0DAE7E]/10 text-[#0DAE7E] dark:bg-[#4FE3B0]/10 dark:text-[#4FE3B0]'
                      : 'bg-[#8A877E]/10 text-[#55534D] dark:bg-[#C2BFB6]/10 dark:text-[#C2BFB6]'
                  }`}
                >
                  {isDeposit ? <ArrowDownToLine className="h-4.5 w-4.5" /> : <ArrowUpFromLine className="h-4.5 w-4.5" />}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-bold">{isDeposit ? 'Nạp tiền' : 'Rút tiền'}</span>
                    <span className="font-mono-num text-sm font-bold">
                      {isDeposit ? formatUsd(event.amount) : formatUsd(-Number(event.amount))}
                    </span>
                    {event.status === 'pending_review' && (
                      <span className="rounded-full bg-[#E8A23D]/15 px-2 py-0.5 text-[10px] font-bold text-[#B5790A] dark:text-[#E8A23D]">
                        Chờ xác nhận
                      </span>
                    )}
                    {event.status === 'dismissed' && (
                      <span className="rounded-full bg-[#8A877E]/15 px-2 py-0.5 text-[10px] font-bold text-[#55534D] dark:text-[#C2BFB6]">
                        Đã bỏ qua
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#55534D] dark:text-[#C2BFB6]">
                    {formatIsoDisplay(event.occurredDate)}
                    {accounts.length > 1 ? ` · ${accountLabel(event.accountId)}` : ''}
                    {event.method ? ` · ${event.method}` : ''}
                    {event.source === 'auto_detected' ? ' · Tự động từ báo cáo' : ' · Nhập tay'}
                  </p>
                  {event.note && (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-[#55534D] dark:text-[#C2BFB6]">{event.note}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {event.status === 'pending_review' && (
                    <button
                      type="button"
                      onClick={() => quickConfirm(event)}
                      title="Xác nhận đúng"
                      aria-label="Xác nhận đúng"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#0DAE7E] hover:bg-[#0DAE7E]/10 dark:text-[#4FE3B0]"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                  )}
                  {event.status === 'pending_review' && (
                    <button
                      type="button"
                      onClick={() => quickDismiss(event)}
                      title="Không đúng, bỏ qua"
                      aria-label="Không đúng, bỏ qua"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#55534D] hover:bg-[#8A877E]/10 dark:text-[#C2BFB6]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditForm(event)}
                    title="Sửa"
                    aria-label="Sửa giao dịch"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[#55534D] hover:bg-[#8A877E]/10 dark:text-[#C2BFB6]"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(event)}
                    title="Xóa"
                    aria-label="Xóa giao dịch"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-loss hover:bg-[color:var(--pnl-loss-soft)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pagination.totalPages > 1 && (
        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          pageSize={pagination.pageSize}
          onPageChange={pagination.setPage}
          unit="giao dịch"
        />
      )}

      {/* Form thêm / sửa giao dịch */}
      <BottomSheet
        open={sheetOpen}
        onClose={closeForm}
        title={editing ? 'Sửa giao dịch' : 'Thêm giao dịch nạp/rút'}
        subtitle={editing?.source === 'auto_detected' ? 'Phát hiện tự động từ báo cáo Vantage' : undefined}
        footer={
          <div className="flex items-center gap-2">
            {editing?.status === 'pending_review' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave('dismissed')}
                className={`${BTN_DANGER} flex-1`}
              >
                Không đúng, bỏ qua
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(editing ? 'confirmed' : 'confirmed')}
              className={`${BTN_PRIMARY} flex-1`}
            >
              {editing?.status === 'pending_review' ? 'Xác nhận' : 'Lưu'}
            </button>
          </div>
        }
      >
        <div className="space-y-4 py-1">
          {!editing && accounts.length > 1 && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[#55534D] dark:text-[#C2BFB6]">
                Tài khoản
              </span>
              <SelectField
                value={form.accountId}
                onChange={(e) => setForm((f) => ({ ...f, accountId: e.target.value }))}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </SelectField>
            </label>
          )}

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-[#55534D] dark:text-[#C2BFB6]">Loại</span>
            <SegmentedControl
              ariaLabel="Loại giao dịch"
              value={form.type}
              onChange={(v) => setForm((f) => ({ ...f, type: v }))}
              options={[
                { id: 'deposit', label: 'Nạp tiền', icon: <ArrowDownToLine className="h-3.5 w-3.5" /> },
                { id: 'withdrawal', label: 'Rút tiền', icon: <ArrowUpFromLine className="h-3.5 w-3.5" /> },
              ]}
            />
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[#55534D] dark:text-[#C2BFB6]">
              Số tiền (USD)
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="0.00"
              className={`${FIELD_BASE} font-mono-num`}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[#55534D] dark:text-[#C2BFB6]">Ngày</span>
            <input
              type="date"
              value={form.occurredDate}
              max={todayIso()}
              onChange={(e) => setForm((f) => ({ ...f, occurredDate: e.target.value }))}
              className={`${FIELD_BASE} font-mono-num`}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[#55534D] dark:text-[#C2BFB6]">
              Hình thức (tùy chọn)
            </span>
            <input
              type="text"
              value={form.method}
              onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}
              placeholder="Chuyển khoản ngân hàng, crypto, nội bộ sàn..."
              className={FIELD_BASE}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-[#55534D] dark:text-[#C2BFB6]">
              Ghi chú (tùy chọn)
            </span>
            <textarea
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              rows={3}
              placeholder="Lý do nạp thêm vốn, mục đích rút tiền..."
              className={`${FIELD_BASE} min-h-[88px] py-2.5`}
            />
          </label>

          {formError && <p className="text-xs font-semibold text-loss">{formError}</p>}
        </div>
      </BottomSheet>
    </div>
  );
};
