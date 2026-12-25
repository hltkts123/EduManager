# BÁO CÁO BUILDER — TASK-SEC-02B (Setup Wizard + CORS bootstrap header)

- **Vai trò:** Builder (Qoder — Cửa sổ 2)
- **Ngày:** 2026-11-06
- **Trạng thái:** **ĐẠT cả 4 mục — đã kiểm chứng bằng build, pytest, qa_safe, Playwright harness và e2e hồi quy.** Không commit.
- **Closes:** RISK-01 và RISK-02 đã nêu trong `docs/reports/TASK-SEC-02-builder-report.md`.

---

## 1. TÓM TẮT THAY ĐỔI (đúng 5 file Leader liệt kê)

| File | Thay đổi |
|---|---|
| `backend/app/config.py:36-39` | `CORS_ALLOW_HEADERS` thêm `X-EduManager-Bootstrap-Token` |
| `backend/app/routes/auth.py:56-60` | `get_setup_status()` chỉ trả `{"needs_setup": ...}` — bỏ `total_users` |
| `frontend/src/api/client.ts:329-335` | Thêm `api.auth.setupStatus()` và `api.auth.registerInitialAdmin(body, bootstrapToken?)` |
| `frontend/src/pages/Login.tsx` | Setup Wizard: state + `useEffect` thăm `setup-status` + `handleSetupSubmit` + `renderSetupWizard()` + phân nhánh render |
| `backend/tests/test_auth_security.py:259` | `test_15_setup_status_reflects_user_presence` (đổi tên + siết payload), `test_16_cors_allow_headers_admits_bootstrap_token` (DEV-01) |

Không sửa: `backend/app/main.py`, `desktop/*`, `backend/app/services/*`, `frontend/src/types/desktop.d.ts` (đã xong ở SEC-02).

---

## 2. MỤC 1 — CORS & THU GỌN SETUP-STATUS

- `settings.CORS_ALLOW_HEADERS` sau khi đổi (in từ chính `app.config.settings`):
  `Authorization,Content-Type,Accept,Origin,X-Requested-With,X-Request-ID,X-EduManager-Bootstrap-Token`
- Luồng tiêu thụ: `backend/app/main.py:182-185` split chuỗi này thành `allow_headers` khi `ENVIRONMENT=production`, và `main.py:186` raise nếu có `*`. Ở dev, `main.py:184-186` dùng `["*"]` — **nên test CORS không thể chạy ở chế độ dev**, Builder kiểm tra trực tiếp chuỗi allowlist (test_16) thay vì giả lập preflight sẽ luôn pass vô điều kiện.
- `setup-status` giờ không lộ số lượng tài khoản (đóng RISK-05 của SEC-02).

---

## 3. MỤC 2 — API CLIENT

`frontend/src/api/client.ts:329-335` (đặt cuối object `auth`, trước `},`):
```typescript
setupStatus: () => request<{ needs_setup: boolean }>('/auth/setup-status'),
registerInitialAdmin: (body: any, bootstrapToken?: string) =>
  request<any>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: bootstrapToken ? { 'X-EduManager-Bootstrap-Token': bootstrapToken } : undefined,
  }),
```
`headers: undefined` an toàn vì `request()` ở `client.ts:203` làm `new Headers(options.headers)` (chuẩn `RequestInit`, build `tsc -b` đã duyệt).

---

## 4. MỤC 3 — SETUP WIZARD (`frontend/src/pages/Login.tsx`)

Cấu trúc:
- `:18-25` state: `needsSetup`, `checkingSetup`, `setupUsername='admin'`, `setupFullName='Quản trị viên'`, `setupEmail='admin@edumanager.vn'`, `setupPassword`, `setupConfirmPassword`, `setupLoading` (DEV-02).
- `:29-45` `useEffect` mount: gọi `api.auth.setupStatus()`; `needs_setup === true` → bật wizard; `catch` → giữ form đăng nhập thường; `finally` → tắt `checkingSetup`. Có cờ `cancelled` để không `setState` sau unmount.
- `:47-78` `handleSetupSubmit`: kiểm ≥8 ký tự + có chữ + có số → kiểm xác nhận khớp → `await window.eduManagerDesktop?.getBootstrapToken?.()` → `api.auth.registerInitialAdmin({username, full_name, email, password, role:'admin'}, bootstrapToken)` → toast `'Khởi tạo tài khoản quản trị thành công!'` → `await login({username, password})` → `navigate('/')`.
- `:83-178` `renderSetupWizard()`: tiêu đề **"Khởi tạo Quản trị viên"**, mô tả **"Thiết lập tài khoản quản trị ban đầu cho trung tâm gia sư"**, 5 trường (username editable, họ tên, email có icon `Mail`, 2 ô mật khẩu có icon `Lock`, `autoComplete="new-password"`), nút **"Khởi tạo hệ thống & Bắt đầu"** kèm icon `Shield`. Dùng lại đúng bộ class của form đăng nhập (`rounded-xl text-xs bg-slate-50 dark:bg-slate-800/80 …`) nên dark/light tự đồng bộ.
- `:251-259` + `:317` phân nhánh render: `checkingSetup` → spinner `Loader2` "Đang kiểm tra trạng thái hệ thống…" (DEV-02); `needsSetup` → wizard; ngược lại → form đăng nhập cũ **giữ nguyên 100%** (bao gồm ô OTP 2FA của luồng chưa commit khác).
- `:232` demo-credentials badge nay thêm điều kiện `!checkingSetup && !needsSetup` để không hiện "admin/admin123" ngay trên màn hình khởi tạo.

**Tính nhất quán với backend (đã đối chiếu, không đoán):**
- `backend/app/schemas/user.py:14-24` `_validate_password`: ≥8 ký tự, ≤72 byte, **không chứa khoảng trắng**, có cả chữ và số. Client chặn 3/4 điều kiện → xem OBSERVATION-01.
- `user.py:27-30` `username` ≥3, `full_name` ≥2 → giá trị mặc định `admin`/`Quản trị viên` hợp lệ.
- `auth.py:213-217` user đầu tiên bắt buộc `role=admin` → wizard luôn gửi `role: 'admin'`; `auth.py:229-233` cấm gửi `permissions` → wizard không gửi.
- `auth.py:221-228` chỉ yêu cầu header bootstrap khi `ENVIRONMENT=production` **và** DB trống → wizard vẫn chạy được ở dev/browser thuần, và chạy được trên bản desktop nhờ bridge.
- `AuthContext.tsx:42-47` `login()` cần `res.access_token` + `res.user` (`TokenResponse`, `schemas/user.py:132-135`) → luồng tự đăng nhập khớp contract (đã chứng minh bằng harness).

---

## 5. BẰNG CHỨNG NGHIỆM THU

```text
$ npm --prefix frontend run build                 # tsc -b && vite build
✓ built in 1.13s

$ (cwd=backend) python -m pytest tests/test_auth_security.py tests/test_desktop_bootstrap.py -q
18 passed in 4.53s      # test_15 (payload mới) + test_16 (CORS) + 2 test bootstrap

$ python qa_safe.py backend                        # lệnh Leader yêu cầu
48 passed | QA DB Guard: Database is fully intact and unchanged. | [PASS] QA SAFETY HARNESS

$ python qa_safe.py backend-full                   # Builder bổ sung (DEV-04)
621 passed in 82.76s | [PASS] QA SAFETY HARNESS

$ node work/sec02b-wizard-check.cjs               # harness "Mắt thần" (11 check)
HARNESS SUMMARY: 11/11 PASS
SHOTS: wizard-setup-light.png, wizard-setup-dark.png, wizard-setup-1024.png,
       wizard-setup-login-normal.png, wizard-setup-after-auto-login.png

$ (cwd=frontend) E2E_FRONTEND_PORT=5299 E2E_BACKEND_PORT=8777 npm run test:e2e -- dark-theme boot-fallback core.spec.ts
20 passed (1.0m)                                    # loginAsAdmin của toàn bộ e2e không bị vỡ

$ sha256sum backend/edumanager.db
3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35   # KHÔNG ĐỔI
```

### 5.1 Nội dung 11 check của harness
| # | Check | Kết quả |
|---|---|---|
| 1 | Wizard hiện khi `setup-status` trả `needs_setup=true` | PASS |
| 2 | Đủ 5 trường + tên nút "Khởi tạo hệ thống & Bắt đầu" + 2 placeholder; form đăng nhập **biến mất** khi cần setup | PASS |
| 3 | Giá trị mặc định `admin` / `Quản trị viên` / `admin@edumanager.vn` | PASS |
| 4 | Light mode: không phần tử nào `scrollWidth > clientWidth`, không tràn ngang document | PASS |
| 5 | Mật khẩu yếu (`short1`) → toast chặn, **không** gọi `/auth/register` | PASS |
| 6 | Xác nhận không khớp → toast chặn, **không** gọi `/auth/register` | PASS |
| 7 | Submit hợp lệ → đúng 1 request `/auth/register`, header `x-edumanager-bootstrap-token = BOOTSTRAP-TOKEN-FROM-BRIDGE`, `content-type: application/json`, payload `{username, full_name, email, password, role:'admin'}` | PASS |
| 8 | Dark mode: card không còn `rgb(255,255,255)`, không cắt chữ | PASS |
| 9 | Viewport 1024×640: không tràn ngang | PASS |
| 10 | `needs_setup=false` → form đăng nhập thường trở lại, wizard không hiện | PASS |
| 11 | Chuỗi đầy đủ: register OK → `login()` → điều hướng `/` → request API kế tiếp mang `Bearer harness-access-token` | PASS |

### 5.2 Nhận xét ảnh (Mắt thần — Builder đã mở và xem trực tiếp 4 ảnh)
- `shots/wizard-setup-light.png`: card trắng cân đối, tiêu đề + mô tả 2 dòng không đứt chữ, 5 ô cao đều, icon `Mail`/`Lock` thẳng trục trái, nút gradient full-width có `Shield`, footer không bị che. **Không lỗi cắt chữ / lệch trục / scrollbar lạ.**
- `shots/wizard-setup-dark.png`: nền `slate-950`, card `slate-900`, chữ trắng rõ, placeholder xám đọc được, nút xanh nổi bật. Đạt.
- `shots/wizard-setup-1024.png`: card giữa màn, vẫn 1 cột, không tràn. Đạt.
- `shots/wizard-setup-login-normal.png`: form đăng nhập cũ (gồm ô "Mã 2 bước hoặc mã khôi phục") nguyên vẹn → bằng chứng không hồi quy UI.
- `shots/wizard-setup-after-auto-login.png`: chỉ dùng làm **bằng chứng luồng** (API dashboard bị mock nên nội dung rỗng), **không** dùng làm chuẩn nghiệm thu giao diện.

---

## 6. DEVINATION

- **DEV-01** — thêm `test_16_cors_allow_headers_admits_bootstrap_token` (Leader chỉ yêu cầu cập nhật test_15). Lý do: thay đổi CORS là cửa chặn sống còn của wizard mà chưa có test nào; test_16 assert chuỗi allowlist production, không giả lập preflight trong dev (sẽ pass giả). Bỏ được nếu Leader muốn giữ đúng đề bài.
- **DEV-02** — thêm `setupLoading` (chống double-submit) và khối spinner khi `checkingSetup`; đề bài không định nghĩa UI lúc đang thăm `setup-status`. Nếu bỏ, form đăng nhập sẽ hiện rồi bị thay bằng wizard (giật) với DB trống.
- **DEV-03** — ẩn demo-credentials badge khi `checkingSetup || needsSetup` (1 điều kiện, `Login.tsx:234`).
- **DEV-04** — chạy thêm `qa_safe.py backend-full` và e2e, vì `qa_safe.py backend` (mode rút gọn ở `qa_safe.py:60-63)` **không** chứa `test_auth_security.py` (lệch harness đã báo ở SEC-01/SEC-02).
- **DEV-05** — phải dùng cổng riêng cho e2e (`E2E_FRONTEND_PORT=5299`, `E2E_BACKEND_PORT=8777`) vì `localhost:5173` đang bị một tiến trình **không thuộc phiên này** chiếm; Playwright từ chối khi `reuseExistingServer:false`. **Không tắt tiến trình đó.**
- **DEV-06 (minh bạch sự cố)** — trong lúc chèn `renderSetupWizard`, một lệnh Edit của tôi đã làm mất dòng khai báo `const handleSubmit = …` (thân hàm bị mồ côi). Phát hiện ngay bằng đọc file, khôi khai báo, và xác nhận lại bằng `tsc -b` + 20 e2e login. Không còn dấu vết trong mã cuối.

---

## 7. OBSERVATION CÒN LẠI (không tự sửa)

- **OBSERVATION-01** — client không chặn **mật khẩu có khoảng trắng**, còn backend `_validate_password` (`schemas/user.py:20-21`) thì có → người dùng nhập "abcd 1234" sẽ qua kiểm tra client rồi nhận 422. Chỉ cần thêm `!/\s/.test(setupPassword)` vào `Login.tsx:49` nếu Leader muốn siết ngay ở UI (1 dòng, ngoài đề bài nên Builder không tự thêm).
- **OBSERVATION-02** — wizard là endpoint công khai khi DB trống ở chế độ **dev** (`auth.py:221` chỉ gác production): ai cũng tạo được admin đầu tiên nếu chưa có user. Trên desktop `ENVIRONMENT=production` (`main.cjs:94`) nên bắt buộc token; rủi ro chỉ ở cấu hình dev/docker.
- **OBSERVATION-03** — `registerInitialAdmin(body: any)` dùng `any` theo đúng spec; repo đã có thói quen tương tự (`api.auth.login` trả `request<any>`), nhưng về lâu dài nên có type `UserCreate` phía client.
- **OBSERVATION-04** — harness nằm ở `work/sec02b-wizard-check.cjs` (scratch, không phải `frontend/e2e/`). Nếu Leader muốn nó thành gate vĩnh viễn, cần chuyển thành `frontend/e2e/setup-wizard.spec.ts` — việc đó chạm vào danh sách file ngoài ủy quyền nên Builder chỉ đề xuất.

---

## 8. Ranh giới & vệ sinh phiên làm việc

| Hạng mục | Trạng thái |
|---|---|
| `backend/edumanager.db` | SHA-256 **không đổi** `3ea1babf…de35`; `qa_db_guard` "fully intact and unchanged" |
| `desktop/`, `backend/app/services/`, `main.py`, `schemas/` | 0 thay đổi ở SEC-02B |
| Sửa đổi chưa commit của luồng khác (`auth.py` 2FA/refresh, `Login.tsx` ô OTP, 24 tracked-deletion cũ) | **giữ nguyên**, chỉ cộng dồn phần của SEC-02B |
| `backend/edumanager_e2e_*.db` do e2e tạo | **đã xóa** sau khi chạy (`no e2e residue`) |
| Tiến trình dev server 5199/5299/8777 | **đã tắt**, cổng sạch |
| `git add` / `commit` / `push` | **KHÔNG thực hiện** |
| Artifact mới | `work/sec02b-wizard-check.cjs`, 5 ảnh `shots/wizard-setup-*.png`, báo cáo này |
