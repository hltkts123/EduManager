# TASK-SEC-01 — Builder Report (Đã thực thi sửa mã)

- **Mã nhiệm vụ:** TASK-SEC-01 — Vá 3 lỗi bảo mật (Timezone JWT Revocation / Hardcoded Fallback Key / Plaintext Password trong log)
- **Vai trò thực hiện:** Builder (Qoder)
- **Ngày thực hiện:** 2026-11-06
- **Kết luận:** **Cả 3 mục đã sửa xong; 618/618 backend test pass; DB sản xuất bất biến. Không commit.**
- **Khác biệt so với TASK-01..04:** đây là task **yêu cầu sửa mã** và **chưa có file spec** trong `docs/tasks/` (Gate 0 chưa được lập).

---

## 1. Tóm tắt file đã sửa (phần của Builder)

| File | Thay đổi của Builder | Ghi chú phạm vi |
|---|---|---|
| `backend/app/utils/time.py` | Thêm `to_utc_timestamp(dt)` (`:15-19`) | File đang **untracked** (`??`) trước đó |
| `backend/app/middleware/auth.py` | Import `to_utc_timestamp` (`:11`); `create_access_token` `:34`; `get_current_user` `:66`; `get_current_user_optional` `:107` — tổng **4 dòng** | File đã có sửa đổi uncommitted khác (`git diff` = +40/−10, **không phải toàn bộ của tôi**) |
| `backend/app/services/encryption.py` | Xóa `key = b"ZmDfcTF7_60GrrY167zsiPd67pEvs0aGOv2oasOM1Pg="`; thay `Fernet.generate_key()` (`:33`); đổi text cảnh báo (`:29-32`); cập nhật docstring `:7` | Nhánh `RuntimeError` production **đã có sẵn** trong working tree trước khi Builder sửa |
| `backend/app/services/desktop_bootstrap.py` | `logger.warning("...: %s", password)` → `logger.info("Đã khởi tạo tài khoản quản trị viên ban đầu. Vui lòng đổi mật khẩu ngay trong lần đăng nhập đầu tiên.")` (`:36-39`) | File **untracked** (`??`) — chưa từng vào git |
| `backend/tests/test_auth_security.py` | +124 dòng: imports (`calendar`, `datetime/timezone`, `pathlib`, `cryptography.fernet`, `jose`, `encryption`, `to_utc_timestamp/utc_now`), hằng `BURNED_FALLBACK_KEY`, 5 test `test_10`–`test_14` | HEAD chỉ có 87 dòng / ít test hơn; working tree trước sửa là 133 dòng |

### 1.1. Kiểm chứng mục tiêu từng Mục

- **Mục 1 — epoch UTC chuẩn.** `to_utc_timestamp` attach `timezone.utc` cho naive, giữ nguyên cho aware. `grep "to_utc_timestamp" auth.py` = 4 điểm đúng chỉ thị; **không còn** `.timestamp()` thô ở 3 điểm đó.
- **Mục 2 — hết key cứng.** `grep -rn "ZmDfcTF7" --exclude-dir=node_modules` nay chỉ còn:
  - `backend/app/services/__pycache__/encryption.cpython-312.pyc` (artefact build cũ, sẽ tự sinh lại — không phải nguồn)
  - `backend/tests/test_auth_security.py` (dùng làm **chứng cứ phủ định**: test_assert key đó không xuất hiện trong source + không giải mã được)
- **Mục 3 — không còn plaintext password trong log.** Không còn bất kỳ `logger.*` nào nhận biến `password`; `password` chỉ đi vào `get_password_hash`.

---

## 2. Bằng chứng test là "phá được bug" (break-case)

Chạy phép tính trực tiếp trên middleware (không sửa mã):

```
local tz offset (h): -7.0
OLD threshold  password_changed_at.timestamp(): 1793928832.385218
NEW threshold  to_utc_timestamp(...)        : 1793954032.385218
gap seconds   : 25200.0
token issued 60s BEFORE change -> old code revokes? False
                                        new code revokes? True
```

**Đây chính là lỗ hổng Mục 1:** trên máy UTC+7, phép so sánh cũ để lệch **25.200 giây = 7 giờ** → token phát hành *trước* lần đổi mật khẩu tới gần 7 giờ vẫn bị coi là *sau*, nên **JWT revocation gần như vô hiệu**. `test_10` fail trên mã cũ và pass trên mã mới → test không phải rỗng.

---

## 3. Inner Loop Verification — toàn bộ lệnh đã chạy

| Lệnh | Exit | SUMMARY |
|---|---|---|
| `python -m pytest tests/test_auth_security.py -q` (cwd `backend/`) | **0** | `14 passed in 3.29s` (9 test cũ + 5 test mới) |
| `pytest tests/test_auth_security.py tests/test_desktop_bootstrap.py tests/test_time_utils.py tests/test_outlook_suite.py tests/test_outlook_oauth_state.py tests/test_production_hardening.py tests/test_backup.py tests/test_account_security.py -q` | **0** | `64 passed in 23.54s` — hồi quy trực tiếp vùng encryption/bootstrap/auth |
| `python qa_safe.py backend` *(lệnh Mục 5 chỉ định)* | **0** | `48 passed in 9.08s` + `QA DB Guard: Database is fully intact and unchanged.` + `[PASS] QA SAFETY HARNESS` |
| `python qa_safe.py backend-full` | **0** | **`618 passed in 83.71s`** + DB Guard intact + `[PASS] QA SAFETY HARNESS` |

### ⚠️Deviation phải báo
`qa_safe.py` **mode `backend` KHÔNG chạy test của TASK-SEC-01**: target hard-code của nó là
`tests/test_safety_harness.py tests/test_recurring_weekday_rule_edit.py tests/test_recurrence_rule_integrity.py`
(`qa_safe.py:60-63`). Chạy riêng lệnh Mục 5 sẽ cho "PASS" **mà không hề chạm** 5 test mới.
→ Builder đã chạy thêm `pytest tests/test_auth_security.py` và `qa_safe.py backend-full` để có bằng chứng thật.

Không chạy `npm --prefix frontend run build`: task này chỉ đụng backend, 0 file frontend thay đổi.

---

## 4. Zero-Data-Loss

| Mốc | SHA-256 `backend/edumanager.db` |
|---|---|
| Trước khi sửa/chạy test | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Sau `qa_safe.py backend-full` | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |

**Bất biến 100%**, và đây là kết luận **độc lập** từ `scripts/qa_db_guard.py before|after` do QA harness tự đối soát: *"Database is fully intact and unchanged."* Sandbox: `backend/edumanager_pytest.db` (được `safe_delete_db` dựng lại mỗi lần chạy).

---

## 5. HỆ QUẢ VẬN HÀNH PHÁT SINH — Leader buộc phải quyết

### 5.1 [TRUNG BÌNH–CAO] Mất khả năng giải mã secret đã lưu trong dev/desktop
`backend/.env.example:47` và `.env.docker.example:57` đang để **`ENCRYPTION_KEY=` trống**, còn `config.py:8 ENVIRONMENT = "development"`. Sau bản vá, mỗi process dev/desktop sinh **ephemeral key khác nhau** → mọi bản ghi đã mã hóa bằng `secret_storage` / OAuth token (`app/services/__init__.py`, `secret_storage.py:19,27`) **không còn giải mã được sau khi restart**, và dữ liệu mã hóa bằng key cũ thì **mất vĩnh viễn**.
- Hệ quả thấy ngay: user Outlook phải **re-auth sau mỗi lần khởi động lại**.
- Đề xuất (không tự làm): key persistence riêng cho desktop (ví dụ file key trong `%APPDATA%` với ACL chỉ user, hoặc Windows DPAPI), và hướng dẫn rotate cho Docker/production.

### 5.2 [CAO] Key `ZmDfcTF7…` phải được coi là ĐÃ LỘ
Nó nằm trong git history (`HEAD:backend/app/services/encryption.py`). Mọi DB từng mã hóa bằng key này — đặc biệt bản desktop đã phát tán — cần được **mã hóa lại bằng key mới** sau khi cấp `ENCRYPTION_KEY`, vì ai có repo đều giải mã được. Đây là việc migration, không phải việc Builder.

### 5.3 [CAO] Tài khoản admin đầu tiên của bản desktop hiện KHÔNG THỂ ĐĂNG NHẬP
Sau khi bỏ log, dòng password random **không còn kênh nào để user biết** — `ensure_initial_desktop_admin()` chỉ trả `bool` (`desktop_bootstrap.py:21,53`), và `main.py:454-455` chỉ log *"Đã tạo tài khoản quản trị ban đầu cho bản Windows."* Nếu `EDUMANAGER_INITIAL_ADMIN_PASSWORD` không được set, mật khẩu `secrets.token_urlsafe(18)` (`:35`) bị vứt → **first-run desktop bị khóa ngoài**.
- `test_desktop_bootstrap.py:43` vẫn pass vì test set env password sẵn → **bộ test không bắt được lỗi hồi quy này**.
- Đề xuất cho Leader chọn: (a) buộc set `EDUMANAGER_INITIAL_ADMIN_PASSWORD` khi first-run và raise nếu thiếu; (b) ghi mật khẩu ra **một file duy nhất, 0600/ACL user, tự xóa sau lần đọc đầu**; (c) flow "recovery code" in ra console 1 lần. Builder không tự ý thiết kế chính sách.

### 5.4 Nhà cửa git
- `backend/app/utils/time.py`, `backend/app/services/desktop_bootstrap.py` **đang untracked**; nếu Leader commit TASK-SEC-01 mà quên `git add` 2 file này, **HEAD sẽ vỡ** (auth.py import hàm không tồn tại) — đúng vết xe đổ P1 đã báo ở TASK-03.
- `auth.py` / `test_auth_security.py` còn lẫn thay đổi uncommitted **không thuộc** TASK-SEC-01 → commit gộp sẽ mang theo.

---

## 6. Ranh giới quyền đã giữ

- Chỉ sửa đúng **5 file** đề bài liệt kê; không tạo file mới, không sửa file frontend, không đổi config/env.
- Không `git add` / `commit` / `push`; không tự tạo spec Gate 0 cho TASK-SEC-01.
- File duy nhất Builder tạo: `docs/reports/TASK-SEC-01-builder-report.md`.

---

## 7. Đề xuất bước tiếp theo

NONE
