# BÁO CÁO BUILDER — TASK-CLEANUP (Xóa backup rác ~480MB leaking PII + script tạm)

- **Vai trò:** Builder (Qoder — Cửa sổ 2)
- **Ngày thực hiện:** 2026-11-06
- **Trạng thái:** **ĐÃ THỰC THI XONG — ĐẠT** (không commit, chờ lệnh "ĐỒNG Ý GHÉP" của Leader)
- **Cổng an toàn:** ZERO-DATA-LOSS — đã xác minh trước và sau khi xóa.

---

## 1. KẾT QUẢ TỔNG QUAN

| Chỉ số | Giá trị |
|---|---|
| File đã xóa | **39** |
| Dung lượng giải phóng | **492.194.219 bytes = 469,39 MB** |
| SHA-256 DB sản xuất trước khi xóa | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| SHA-256 DB sản xuất sau khi xóa | `3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35` |
| Kết quả hash | **BẤT BIẾN — không ghi đè, không đụng tới DB sản xuất** |
| `qa_safe.py backend` | **48 passed / 0 failed** + `[PASS] QA SAFETY HARNESS` + `QA DB Guard: Database is fully intact and unchanged.` |
| GUARD-FAIL trong lệnh xóa | **0** (script có guard-check bắt buộc trước khi xóa) |

---

## 2. DANH SÁCH ĐÃ XÓA THEO NHÓM

### Nhóm A — `backups/` (6 file, 484.515.181 B ≈ 462,02 MB) — **NGUỒN RÒ RỈ PII LỚN NHẤT**
```
backups\edumanager_full_system_20261014_062730.zip     470.080.592   <-- ~448 MB, chứa toàn bộ DB + env
backups\edumanager_full_system_20261016_174734.zip       6.137.647
backups\edumanager_full_system_20261016_174803.zip       5.544.430
backups\edumanager_20261016_174042.sqlite                  974.848
backups\edumanager_20261014_062720.sqlite                  892.928
backups\edumanager_20261013_092020.sqlite                  884.736
```

### Nhóm B — `backend/backups/` (7 file, 2.990.080 B ≈ 2,85 MB)
```
backend\backups\edumanager_system_snapshot_20261016_174734.sqlite     974.848
backend\backups\edumanager_system_snapshot_20261016_174803.sqlite     974.848
backend\backups\edumanager_system_snapshot_20261016_174049.sqlite     974.848
backend\backups\.edumanager-20261014-054518-558593.db.vuks0_dr.db-shm  32.768
backend\backups\.edumanager-20261014-054508-674877.db.yj9lx08n.db-shm  32.768
backend\backups\.edumanager-20261014-054518-558593.db.vuks0_dr.db-wal      0
backend\backups\.edumanager-20261014-054508-674877.db.yj9lx08n.db-wal      0
```

### Nhóm C — DB tạm / WAL-SHM mồ côi (8 file, 4.453.064 B ≈ 4,25 MB)
```
backend\edumanager_e2e_1793043703273-16864.db-wal     3.996.432
backend\edumanager_uisandbox.db-wal                     350.232
edumanager.db                                           204.800   <-- bản sao schema rỗng (xem mục 3)
backend\edumanager_e2e_1793043703273-16864.db-shm        32.768
backend\edumanager_uisandbox.db-shm                      32.768
disposable.db-shm                                        32.768
backend\edumanager_e2e_1793043703273-16864.db             4.096
disposable.db-wal                                             0
```
> **`backend/edumanager_uisandbox.db` (1.048.576 B) ĐÃ ĐƯỢC GIỮ LẠI** — đề bài chỉ liệt kê `-shm`/`-wal` của nó. Đây là DB sandbox tái sử dụng được.

### Nhóm D — Script tạm không còn tham chiếu (18 file, 35.094 B)
```
frontend\write_hook2.py 11.377 | frontend\extract_useClassForm.cjs 3.487 | refactor_classes.py 3.149
frontend\write_hooks.py 2.846  | frontend\refactor_classes.cjs     2.815 | fix_update.py 2.696
fix_tests.py 1.583 | frontend\temp12.txt 1.387 | fix_docs.py 982 | fix_teardown.py 889
fix_policy.py 802 | check_drift.py 801 | frontend\delete_lines.cjs 776 | frontend\temp11.txt 593
extract_useLessonForm.py 286 | fix_imports.py 284 | frontend\temp11.py 175 | frontend\temp12.py 166
```
Đã kiểm tra **trước khi xóa**: cả 18 basename cho **0 tham chiếu** (`noref`) trong `backend/app`, `frontend/src`, `desktop/src`, `scripts/`, `package.json`, `*.ps1`, `.gitlab-ci.yml`.

---

## 3. CHỨNG MINH AN TOÀN TRƯỚC KHI XÓA

1. **`edumanager.db` ở gốcRepo KHÔNG phải DB sản xuất.**
   - DB sản xuất thật = `backend/edumanager.db`: **29 bảng / 1 user / 24 học sinh**.
   - DB gốc repo `edumanager.db`: **21 bảng / 0 user / 0 học sinh**,-size cố định từ 2026-09-22 → bản sao schema chết.
   - Bộ khởi động `Start-EduManager.ps1:174` chạy `cd /d "$BackendDir" && python -m uvicorn app.main:app` → tiến trình thật **không bao giờ** mở DB ở gốc. Kết luận: xóa được, đúng đề bài.
2. **Toàn bộ mục tiêu xóa đều đã bị gitignore** (`.gitignore:19-24,46-47` và `backend/.gitignore:1`) → không có DB/backup nào nằm trong lịch sử commit của repo.
3. **Hash DB sản xuất đã lấy TRƯỚC khi chạy lệnh xóa** (bắt buộc, không làm ngược): khớp tuyệt đối với hash sau khi xóa.
4. **Script xóa có guardrail** (`work/task-cleanup.ps1`):
   - `foreach` đối tượng bảo vệ trước: mọi đường dẫn nằm trong `backend\app`, `frontend\src`, `desktop\src` hoặc trùng `backend\edumanager.db` → in `GUARD-FAIL` và `exit 1` **trước khi** xóa bất kỳ file nào.
   - Post-check: bắt buộc `backups/`, `backend/backups/`, `backend/edumanager.db` vẫn tồn tại, nếu mất → `exit 1`.
   - Đã **dry-run** trước (`-DryRun`): 39 ứng viên, 469,39 MB, 0 guard-fail — sau đó mới chạy thật.

---

## 4. NGHIỆM THU SAU KHI XÓA

```text
$ python qa_safe.py backend
...
============================= 48 passed in 12.33s =============================
QA DB Guard: Database is fully intact and unchanged.
[PASS] QA SAFETY HARNESS: All tests passed and production DB is safe.

$ sha256sum backend/edumanager.db
3ea1baffeef4386fe3638b36d8534351be4a70ea5d43baae6ab94c5277a1de35   (KHÔNG ĐỔI)

$ ls -A backups          -> (rỗng, thư mục vẫn tồn tại)
$ ls -A backend/backups  -> (rỗng, thư mục vẫn tồn tại)
```
Đúng yêu cầu "Giữ lại thư mục rỗng `backups/` và `backend/backups/`".

**Kiểm tra bổ sung** (đề phòng việc xóa làm hỏng thay đổi TASK-SEC-01 đang chờ ghép):
```text
$ DATABASE_URL=sqlite:///./edumanager_pytest.db SECRET_KEY=... python -m pytest tests/test_auth_security.py -q
14 passed in 3.67s
```
→ 5 test SEC-01 (`test_10`–`test_14`) vẫn PASS sau cleanup.

> **Ghi chú DEV-01 (lặp lại từ SEC-01):** chế độ `qa_safe.py backend` chỉ chạy 3 file (`qa_safe.py:60-63`: `test_safety_harness.py`, `test_recurring_weekday_rule_edit.py`, `test_recurrence_rule_integrity.py`) — **không** tự chạy `test_auth_security.py`. Nên Builder đã chạy thêm pytest đích danh ở trên; không sửa `qa_safe.py` (ngoài phạm vi TASK-CLEANUP).

---

## 5. TÁC ĐỘNG LÊN GIT — DÀN XẾP CHO LEADER

Lệnh xóa tạo ra **11 deletion của file đang được git theo dõi** (Leader cần `git rm`/commit để đóng):
```
extract_useLessonForm.py
frontend/delete_lines.cjs
frontend/extract_useClassForm.cjs
frontend/refactor_classes.cjs
frontend/temp11.py
frontend/temp11.txt
frontend/temp12.py
frontend/temp12.txt
frontend/write_hook2.py
frontend/write_hooks.py
refactor_classes.py
```
**28 file còn lại trong mục xóa** (DB, backup, script `fix_*.py`, `check_drift.py`) **không được git theo dõi → KHÔNG THỂ KHÔI PHỤC bằng git.** Đây là hệ quả trực tiếp của yêu cầu "xóa vĩnh viễn"; toàn bộ danh sách nằm trong đề bài đã duyệt.

---

## 6. PHÁT HIỆN PHẢI BÁO (KHÔNG TỰ XỬ LÝ)

### P2-A — 24 deletion **có trước**, không do TASK-CLEANUP tạo ra
`git status` hiển thị 35 tracked-deletion; đối chiếu với bảng 39 file của script thì **chỉ 11 là của tôi**, 24 cái còn lại **đã biến mất từ trước phiên này**:
```
backend/fix_commits.py, backend/patch_audit.py, backend/patch_classes.py, backend/patch_imports.py,
backend/temp.txt, backend/temp2.txt, backend/temp_view.py,
backend/temp3.py, temp4.py, temp5.py, temp6.py, temp7.py, temp8.py, temp9.py, temp10.py,
backend/temp4.txt, temp5.txt, temp6.txt, temp7.txt, temp8.txt, temp9.txt,
frontend/e2e/deprecate-periods-ui.spec.ts
frontend/e2e/recurring-weekday-edit.spec.ts
frontend/e2e/sync-lesson-students.spec.ts
```
- **Không khôi phục, không commit** — ngoài phạm vi ủy quyền.
- **Rủi ro thật:** 3 file `frontend/e2e/*.spec.ts` là **test e2e đang được theo dõi**, vẫn còn trong `HEAD`. Nếu pipeline gọi chúng, e2e sẽ fail. Đây là quyết định của Leader: commit-deleted hay `git checkout HEAD -- frontend/e2e`.

### P2-B — Sidecar mồ côi ở gốc repo (không có trong đề bài → tôi để lại)
```
edumanager.db-shm   32.768   (mtime 2026-11-06)
edumanager.db-wal        0
```
`-wal` có kích thước 0 và `-shm` chỉ là file khóa → **không chứa dữ liệu, không rò PII**. Đề bài không liệt kê, nên Builder **không tự ý xóa**. Nếu Leader muốn dọn nốt, đây là 2 file vô hại còn lại của `edumanager.db` (gốc) vừa bị xóa.

### P2-C — `edumanager_pytest.db` ở gốc repo (442.368 B, 2026-11-06)
Tồn tại vì bẫy đã biết: đường dẫn DB trong `backend/tests/conftest.py:7` là **tương đối với cwd**, nên một lần pytest chạy từ gốc repo đã để DB lại đây. Không nằm trong đề bài → giữ nguyên, chỉ cảnh báo (chứa dữ liệu seed, không phải PII thật).

### P1-D — **Phải lưu lại nội dung trước khi mất**: delta chưa commit của `frontend/extract_useClassForm.cjs`
File này **được git theo dõi, đang có sửa đổi chưa commit**, và TASK-CLEANUP yêu cầu xóa nó. Builder đã **chụp lại diff trước khi xóa** để không mất công trình:
```diff
@@ -7,7 +7,7 @@
-const formatMoneyIndex = content.indexOf(endHookSearch);
+const _formatMoneyIndex = content.indexOf(endHookSearch);
```
*(index blob `ce69a02..3f2d2f4`)*. Vì file đã bị xóa nên `git diff` **không còn** hiển thị sửa đổi này. Nếu cần khôi phục: chạy `git checkout HEAD -- frontend/extract_useClassForm.cjs` rồi áp lại 1 dòng trên.
→ **Không có dữ liệu nào khác bị mất.** Đây là **sửa đổi chưa commit duy nhất** nằm trong danh sách xóa (đã rà `git status` cho toàn bộ 39 mục tiêu trước khi chạy).

---

## 7. XÁC NHẬN Ranh giới ủy quyền (Boundary check)

| Nội dung | Trạng thái |
|---|---|
| `backend/edumanager.db` | **Còn nguyên, SHA-256 bất biến** |
| `backend/app/` | **0 thay đổi** (script từ-chối-by-guard; không sửa nguồn) |
| `frontend/src/` | **0 thay đổi** |
| `desktop/src/` | **0 thay đổi** |
| `backups/`, `backend/backups/` | **Tồn tại, rỗng** — đúng yêu cầu |
| `git add` / `git commit` / `git push` | **KHÔNG thực hiện** — Builder không bao giờ commit |
| Artifact tạo mới | `work/task-cleanup.ps1` (script xóa có guardrail), báo cáo này |

---

## 8. KẾT LUẬN — ĐẠT

- **ĐẠT Gate dung lượng:** giải phóng **469,39 MB** (492.194.219 B), trong đó ~448 MB là `.zip` full-system chứa DB + env (nguồn rò PII chính).
- **ĐẠT Gate an toàn dữ liệu:** DB sản xuất không đổi hash trước/sau; `qa_safe.py` sentinel xác nhận "fully intact and unchanged".
- **ĐẠT Gate phạm vi:** đúng 39 mục tiêu đề bài; guardrail chặn mọi đường dẫn nguồn/DB; không sửa source.
- **Chờ Leader:** (1) 24 tracked-deletion có trước — đặc biệt 3 file `frontend/e2e/*.spec.ts`; (2) 11 tracked-deletion của cleanup cần commit; (3) 1 dòng delta của `extract_useClassForm.cjs` (mục 6 P1-D) cần quyết định giữ hay bỏ; (4) 2 sidecar mồ côi ở gốc + `edumanager_pytest.db` ở gốc có dọn nốt không.
