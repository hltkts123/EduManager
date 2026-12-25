# BÁO CÁO BUILDER — TASK-SEC-02 (safeStorage/DPAPI + Setup Status)

- **Vai trò:** Builder (Qoder — Cửa sổ 2)
- **Ngày:** 2026-11-06
- **Trạng thái:** **Mục 1 + Mục 2 = ĐẠT & ĐÃ KIỂM CHỨNG. Mục 3 = CHƯA THỰC THI (lệnh bị cắt — xem mục 5).** Không commit.

---

## 1. TÓM TẮT THEO TỪNG MỤC

| Mục | Nội dung | Trạng thái |
|---|---|---|
| 1 | `safeStorage` (DPAPI) cho `secret.key`, `encryption.key`, `bootstrap.token` + IPC bridge | **ĐẠT** |
| 2 | `GET /auth/setup-status` + `ensure_initial_desktop_admin` không còn tự sinh mật khẩu + 2 test | **ĐẠT** |
| 3 | Setup Wizard trên `frontend/src/api/client.ts` + `frontend/src/pages/Login.tsx` | **CHƯA LÀM — đề bài không kèm chi tiết** |

---

## 2. MỤC 1 — ELECTRON `safeStorage` (DPAPI)

### `desktop/src/main.cjs`
| Dòng | Thay đổi |
|---|---|
| `:1` | `const { app, BrowserWindow, ipcMain, shell, safeStorage } = require('electron');` |
| `:38` | Hàm mới `readOrCreateProtectedSecret(filename, byteLength, encoding = 'hex')` — 4 nhánh đúng spec (`.enc` + DPAPI → decrypt; plaintext cũ → migrate sang `.enc` rồi `fs.unlinkSync`; chưa có gì → `crypto.randomBytes` và lưu `.enc`, hoặc plaintext `mode: 0o600` khi DPAPI không khả dụng) **+ 1 nhánh guard bổ sung (DEV-01)** |
| `:73` | `readOrCreateSecret()` → `readOrCreateProtectedSecret('secret.key', 48, 'hex')` |
| `:77` | `readOrCreateEncryptionKey()` → `readOrCreateProtectedSecret('encryption.key', 32, 'base64')` |
| `:81` | `getOrCreateBootstrapToken()` → `readOrCreateProtectedSecret('bootstrap.token', 32, 'hex')` |
| `:92` | `backendEnvironment()` thêm `BOOTSTRAP_TOKEN: getOrCreateBootstrapToken(),` |
| `:342` | `ipcMain.handle('app:get-bootstrap-token', () => getOrCreateBootstrapToken());` |

Không còn đường dẫn ghi plaintext cũ (`fs.writeFileSync(secretPath…)` / `(keyPath…)` đã bị loại hẳn — harness kiểm tra định kỳ bằng regex).

### `desktop/src/preload.cjs:5`
```js
getBootstrapToken: () => ipcRenderer.invoke('app:get-bootstrap-token'),
```

### `frontend/src/types/desktop.d.ts:21`
```ts
getBootstrapToken?: () => Promise<string>;
```

### Khớp nối backend (đã có sẵn, không sửa)
`BOOTSTRAP_TOKEN` env → `backend/app/config.py:31` (`BOOTSTRAP_TOKEN: Optional[str] = None`) → `backend/app/routes/auth.py:224` dùng `hmac.compare_digest` để gác `POST /auth/register` khi DB trống và `ENVIRONMENT=production`. Đây chính là kênh mà Setup Wizard sẽ dùng.

---

## 3. MỤC 2 — BACKEND

### `backend/app/routes/auth.py:56-64`
```python
@router.get("/setup-status")
def get_setup_status(db: Session = Depends(get_db)):
    """Kiểm tra xem hệ thống có cần thiết lập tài khoản quản trị viên ban đầu hay không."""
    total_users = db.query(User).count()
    return {"needs_setup": total_users == 0, "total_users": total_users}
```
Công khai: `app.include_router(auth.router)` ở `backend/app/main.py:212` **không** gắn `dependencies=auth_deps`, và trong file `auth.py` route này không có `Depends(get_current_user)` → đúng 200 không cần token (test_15 kiểm chứng).

### `backend/app/services/desktop_bootstrap.py`
- `:34` `password = os.getenv("EDUMANAGER_INITIAL_ADMIN_PASSWORD", "").strip()`
- `:35-39` không có mật khẩu → `logger.info("Chưa có tài khoản quản trị. Sẵn sàng cho luồng Onboarding thiết lập ban đầu qua giao diện.")` rồi `return False`. **`secrets.token_urlsafe(18)` đã bị xóa hẳn.**
- `:21-30` docstring + module docstring cập nhật; `import secrets` (`:10` cũ) bị xóa vì không còn dùng (DEV-02).
- Nhánh có mật khẩu từ env vẫn tạo admin như cũ (`username`/`email` đọc env, `get_password_hash`, `role="admin"`, `is_active=True`, `return True`).
- Nơi gọi `backend/app/main.py:451-457` **không sửa**: `ensure_initial_desktop_admin` trả `False` → không log "Đã tạo tài khoản quản trị ban đầu" → không nói dối.

### Test mới
| File | Test | Nội dung |
|---|---|---|
| `backend/tests/test_desktop_bootstrap.py:51` | `test_initial_desktop_admin_defers_to_setup_wizard_without_env_password` | thiếu env **và** env chỉ có khoảng trắng → `False`, `added == []`, `commits == 0` |
| `backend/tests/test_auth_security.py:259` | `test_15_setup_status_is_public_and_tracks_user_count` | `count=0` → `{"needs_setup": True, "total_users": 0}`; `count=3` → `{"needs_setup": False, "total_users": 3}`; không có token vẫn 200; DB thật (seed 1 admin) → `needs_setup=False`, `total_users>=1` |

`test_15` dùng `app.dependency_overrides[get_db]` (xóa trong `finally`) để mô phỏng DB trống — **không** xóa user thật của sandbox DB (tránh phá FK và các test khác).

---

## 4. BẰNG CHỨNG NGHIỆM THU

```text
$ node work/sec02-safe-storage-check.cjs
PASS IPC handler app:get-bootstrap-token dang ky
PASS Nhanh A - DB key moi: sinh random, luu .enc, khong con plaintext
PASS Nhanh B - Lan khoi dong sau: doc lai .enc, gia tri bat bien
PASS Nhanh C - Migration plaintext cu -> .enc + xoa file cu
PASS Nhanh D - .enc ton tai nhung DPAPI khong du dung: fail loud, khong sinh key moi
PASS Nhanh E - Moi + DPAPI khong du dung: luu plaintext mode 0600
PASS main.cjs truyen BOOTSTRAP_TOKEN vao backendEnvironment
HARNESS SUMMARY: 7/7 PASS

$ node --check desktop/src/main.cjs && node --check desktop/src/preload.cjs
SYNTAX OK (ca 2)

$ npm --prefix desktop run check
Desktop package validation passed.

$ npm --prefix frontend run build
✓ built in 1.53s

$ (cwd=backend) SECRET_KEY=… DATABASE_URL=sqlite:///./edumanager_pytest.db \
  python -m pytest tests/test_desktop_bootstrap.py tests/test_auth_security.py -q
17 passed in 5.64s

$ python qa_safe.py backend-full
======================= 620 passed in 91.75s (0:01:31) ========================
QA DB Guard: Database is fully intact and unchanged.
[PASS] QA SAFETY HARNESS: All tests passed and production DB is safe.
```

**Zero-data-loss:** SHA-256 `backend/edumanager.db` trước = sau = `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` (bất biến).

**Kiểm chứng định dạng key:** `crypto.randomBytes(32).toString('base64')` (chuẩn base64, có thể chứa `+`/`/`) vẫn được Python `Fernet` chấp nhận vì `urlsafe_b64decode` chỉ dịch `-`/`_` — sample `U66rg0wKFt/mxe6VJhItooE3ts/PJ8eQKFpG3uokQkg=` encrypt OK. Nên vòng tròn-trình `ENCRYPTION_KEY` qua `safeStorage` không làm hỏng key Fernet đang lưu OAuth token trong DB.

**`work/sec02-safe-storage-check.cjs`** (artifact mới, chưa theo dõi): hook `Module._load` để stub `electron`/`child_process`, trỏ `app.getPath('userData')` vào `os.tmpdir()`, `whenReady()` trả promise không bao giờ hoàn tất → main.cjs **không spawn backend thật, không mở cửa sổ, không đụng userData thật**; safeStorage giả bằng `DPAPI:` prefix để kiểm tra đúng 4 nhánh.

---

## 5. VÌ SAO MỤC 3 CHƯA LÀM (DEV-03)

Khối lệnh nhận được **kết thúc ngay sau dòng "Thêm test case kiểm tra endpoint `GET /auth/setup-status`…"** — tức là:
- Không có **[Mục 3]** mô tả sửa `frontend/src/api/client.ts` và `frontend/src/pages/Login.tsx` (thiếu: tên method API, điều kiện render wizard, các trường nhập liệu, cách gắn header `X-EduManager-Bootstrap-Token`, luồng sau khi tạo admin xong).
- Không có **mục Kiểm thử & Nghiệm thu** và **mục Báo cáo yêu cầu** trong đề bài.

Builder **không tự thiết kế UI/giao diện contract** (đã commit với Leader từ TASK-04 rằng tính năng chưa được duyệt Gate 1 thì không tự code). Hai file đó hiện **0 thay đổi từ tôi**; `Login.tsx` còn đang mang +35 dòng sửa đổi chưa commit của luồng 2FA/OTP (không phải của tôi, tôi giữ nguyên).

---

## 6. RỦI RO CẦN LEADER QUYẾT

### RISK-01 — **P1: desktop first-run hiện tại KHÔNG còn tài khoản nào**
Sau thay đổi này, bản Windows chạy lần đầu với DB trống: `ensure_initial_desktop_admin` trả `False` → không admin → màn hình Đăng nhập không thể vào, và **Setup Wizard (Mục 3) chưa tồn tại**.
- So với trạng thái trước: SEC-01 đã ngừng log mật khẩu ngẫu nhiên → vốn đã "tạo tài khoản mà không ai biết mật khẩu" (chính là P1 Builder báo cáo ở `docs/reports/TASK-SEC-01-builder-report.md`, mục "Rủi ro còn lại"). SEC-02 đổi từ *hỏng âm thầm* sang *chờ thiết lập rõ ràng* — đúng hướng, nhưng **chưa hoàn chỉnh**.
- **Khuyến nghị: KHÔNG phát hành `dist:win` nào cho tới khi Mục 3 xong và được nghiệm thu.**

### RISK-02 — **P1: CORS chặn header bootstrap khi wizard chạy ở chế độ dev**
`backend/app/config.py:36-39` `CORS_ALLOW_HEADERS` mặc định **không** có `X-EduManager-Bootstrap-Token`. Frontend dev (`localhost:5173`) gọi backend desktop (`127.0.0.1:17800`) là cross-origin → preflight sẽ từ chối header, wizard fails. `config.py` **không nằm trong danh sách file được phép sửa** của TASK-SEC-02 → Builder không tự thêm. Leader quyết: thêm header vào allowlist, hay phục vụ wizard qua cùng origin.

### RISK-03 — **P2: DPAPI ràng buộc user + machine, ảnh hưởng khôi phục backup**
`.enc` chỉ đọc lại được trên **đúng tài khoản Windows & đúng máy** đã tạo (DPAPI CurrentUser). Hệ quả:
- Copy `userData/data/*.enc` sang máy khác / chạy dưới account khác (kể cả service account) → `SECRET_KEY`, `ENCRYPTION_KEY`, `BOOTSTRAP_TOKEN` mất vĩnh viễn → OAuth token trong DB (`encryption.py` Fernet) và session JWT cũ không giải mã/verify được.
- Cách backup an toàn hơn: chỉ backup `edumanager.db`, hoặc xuất key đã được wrap khi di chuyển máy. **Quy trình restore cần Leader ghi thành văn bản cho người dùng.**
- Nhánh guard DEV-01 ở `main.cjs:38` được thêm chính để biến kịch bản này thành **lỗi hiển thị rõ** thay vì âm thầm xoay key mới (nếu làm theo spec nguyên văn, khi `isEncryptionAvailable()` trả `false` mà `.enc` đã tồn tại, code sẽ rơi xuống nhánh "chưa có file nào" và **sinh khóa mới** → mất dữ liệu đã mã hóa).

### RISK-04 — **P2: `mode: 0o600` không phải ACL trên Windows**
Nhánh fallback (DPAPI không khả dụng) vẫn ghi plaintext; Node `mode` trên NTFS hầu như không có tác dụng. Đây là chấp nhận theo spec, chỉ để Leader biết là nó không tương đương "bảo vệ bởi ACL".

### RISK-05 — **P2: `setup-status` tiết lộ `total_users` cho người chưa xác thực**
Payload trả đúng theo spec. Nếu không cần con số, chỉ `needs_setup` là đủ và ít rò rỉ hơn (endpoint công khai, không rate-limit).

### OBSERVATION-01 — renderer đọc được `BOOTSTRAP_TOKEN`
`getBootstrapToken()` expose cho renderer là **điều kiện cần** để wizard tự đăng ký admin, nhưng đồng nghĩa mọi XSS trên trang Đăng nhập đều có thể lấy token tối cao đó. Không có cách khác trong thiết kế desktop-local; Leader chỉ nên cho phép gọi khi `needs_setup === true`.

---

## 7. DEVIATION KHÁC

- **DEV-01** (`main.cjs:38`): thêm nhánh `throw` khi `.enc` tồn tại mà DPAPI không khả dụng — ngoài spec, để tránh mất dữ liệu đã mã hóa (chi tiết ở RISK-03). Nếu Leader muốn đúng nguyên văn spec, Builder xóa 6 dòng này.
- **DEV-02** (`desktop_bootstrap.py`): xóa `import secrets` thành unused + viết lại docstring/module docstring cho khớp hành vi mới. Không đổi chữ nào trong chuỗi log mà spec yêu cầu.
- **DEV-03**: Mục 3 chưa làm (mục 5).

---

## 8. Ranh giới ủy quyền

| Hạng mục | Trạng thái |
|---|---|
| `frontend/src/api/client.ts` | **0 thay đổi** (thuộc Mục 3 chưa được spec) |
| `frontend/src/pages/Login.tsx` | **0 thay đổi từ Builder**; +35 dòng 2FA/OTP chưa commit của luồng khác **giữ nguyên** |
| `backend/app/routes/auth.py` | chỉ `+9` dòng `setup-status`; **không đụng** +285 dòng refactor 2FA/refresh/rate-limit đang chưa commit |
| `backend/app/main.py`, `config.py`, `services/encryption.py` | 0 thay đổi |
| `backend/edumanager.db` | còn nguyên, SHA-256 bất biến |
| `git add` / `commit` / `push` | **KHÔNG thực hiện** |
| Artifact mới | `work/sec02-safe-storage-check.cjs`, báo cáo này |

**Cần `git add` khi Leader commit** (toàn bộ `desktop/src/` và 2 file sau vẫn **untracked**):
```
desktop/src/main.cjs            desktop/src/preload.cjs
frontend/src/types/desktop.d.ts backend/tests/test_desktop_bootstrap.py
work/sec02-safe-storage-check.cjs   <- (nếu muốn giữ harness trong repo)
```

---

## 9. KẾT LUẬN

- **ĐẠT** Mục 1: key material không còn nằm plaintext trên đĩa khi DPAPI khả dụng; migration tự động, không cần thao tác thủ công; `BOOTSTRAP_TOKEN` đã cấp cho backend và bridge.
- **ĐẠT** Mục 2: backend báo đúng trạng thái cần setup; desktop không còn tự tạo mật khẩu "không thể lấy lại"; 2 test mới + 620 test hồi quy xanh.
- **CHƯA ĐẠT MỤC TIÊU #2 CỦA ĐỀ BÀI** (luồng Onboarding qua giao diện) vì thiếu spec Mục 3 → **RISK-01**: desktop bản hiện tại chưa dùng được cho người dùng mới. cần Leader gửi lại [Mục 3] + lệnh nghiệm thu.
