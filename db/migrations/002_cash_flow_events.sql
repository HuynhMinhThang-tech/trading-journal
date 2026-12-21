-- Bảng lưu giao dịch nạp/rút tiền (không phải mua/bán) — tính năng "Ví".
-- Ứng dụng tự chạy câu lệnh này khi khởi động (CREATE ... IF NOT EXISTS nên chạy lặp lại là an toàn),
-- nên thường KHÔNG cần chạy tay. File này để bạn xem/kiểm soát hoặc chạy thủ công trong Neon SQL Editor.
--
-- Mỗi báo cáo Daily Confirmation của Vantage có dòng "Deposit/Withdrawal" trong A/C Summary — là số ròng
-- PHÁT SINH TRONG KỲ báo cáo đó (không phải lũy kế). Mỗi khi nhập báo cáo mới mà dòng này khác 0, ứng dụng
-- tự tạo một bản ghi nháp (source='auto_detected', status='pending_review') để bạn vào xác nhận/bổ sung
-- ghi chú trong tab Ví. Bạn cũng có thể tự thêm bản ghi thủ công (source='manual').

CREATE TABLE IF NOT EXISTS cash_flow_events (
  id                  TEXT PRIMARY KEY,                 -- 'cfe_' + UUID (thủ công) hoặc 'cfe_auto_' + id snapshot (tự động)
  account_id          TEXT NOT NULL REFERENCES trading_accounts(id),
  account_number      TEXT NOT NULL,
  type                TEXT NOT NULL,                    -- 'deposit' | 'withdrawal'
  amount              NUMERIC(20, 8) NOT NULL,           -- theo đơn vị tiền tệ tài khoản (USD), luôn dương
  occurred_date       TEXT NOT NULL,                     -- YYYY-MM-DD
  method              TEXT NOT NULL DEFAULT '',          -- hình thức: chuyển khoản, crypto, nội bộ sàn...
  note                TEXT NOT NULL DEFAULT '',
  source              TEXT NOT NULL DEFAULT 'manual',    -- 'auto_detected' | 'manual'
  status              TEXT NOT NULL DEFAULT 'confirmed', -- 'pending_review' | 'confirmed' | 'dismissed'
  matched_snapshot_id TEXT,                              -- snapshot báo cáo đã phát hiện ra giao dịch này (nếu có)
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cash_flow_events_type_chk CHECK (type IN ('deposit', 'withdrawal')),
  CONSTRAINT cash_flow_events_status_chk CHECK (status IN ('pending_review', 'confirmed', 'dismissed'))
);

-- Một snapshot chỉ sinh ra tối đa 1 giao dịch tự động (chống trùng khi đồng bộ lại nhiều lần).
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_flow_snapshot ON cash_flow_events(matched_snapshot_id);
CREATE INDEX IF NOT EXISTS idx_cash_flow_account ON cash_flow_events(account_id);
