# Giai đoạn 4: chấm test song song

Ngày: 2026-11-30. Trạng thái: đã duyệt. Tiếp nối [giai đoạn 3](2026-11-29-tang-toc-bien-dich-design.md).

## Mục đích

Máy chấm nhanh hơn (yêu cầu của người dùng). Từ khi chạy hết mọi test, bài chậm phải chờ lâu: 20 test, mỗi test 1 giây là 20 giây,
trong khi máy có 16 luồng mà chỉ chấm 2 bài, mỗi bài chạy lần lượt từng test.

## Các hướng đã cân nhắc

- **Test song song trong một bể suất chạy chung (người dùng chọn).** Nhanh cả khi vắng lẫn khi đông.
- **Chỉ tăng `WORKERS` 2 → 4.** Một dòng, nhưng bài đơn lẻ vẫn chậm.
- **Làm đủ kế hoạch cũ.** Gộp sandbox tiết kiệm tối đa 0,7 ms mỗi test; ghim CPU làm 8 bài nặng bộ nhớ chậm hơn (1,39 so với 1,12 giây).

## Số đo làm căn cứ (WSL2, 16 luồng)

So với chạy một mình, bài nặng bộ nhớ chậm thêm: 2 bài 5%, 4 bài 8%, 8 bài 21%, 16 bài 50%. Bài nặng CPU không chậm đến 8 bài.

## Thiết kế

1. **Suất chạy:** một bể `SLOTS` suất (mặc định 4) dùng chung cho cả tiến trình worker. Biên dịch, chạy một test, hoặc chạy checker
   của test đó đều phải giữ một suất. Xếp hàng theo thứ tự đến, nên nhiều bài chia đều nhau.
2. **Số bài nhận cùng lúc:** `WORKERS` mặc định 4, bằng số suất.
3. **Làn chạy trong một bài:** test đầu chạy ở box chính như hiện nay. Nếu test đó tốn từ 10 ms giờ thực trở lên và còn từ 2 test,
   mở thêm làn, tối đa `SLOTS` làn kể cả làn chính. Bài nhỏ vì vậy không tốn thêm 4 ms dựng box.
4. **Box của làn phụ:** mỗi làn có box riêng (số = bài + 2000 × làn) và box checker riêng (+ 1000 như cũ). File sau biên dịch được chép
   sang: chỉ file thường, không đi theo symlink. Bài chạy chỉ đọc như cũ. Mỗi làn tự dọn box khi xong, kể cả khi lỗi.
5. **Nhận việc:** các làn lấy test kế tiếp theo thứ tự. Kết quả ghi theo vị trí test, nên đầu ra không phụ thuộc thứ tự chạy xong:
   verdict và chi tiết vẫn theo test hỏng đầu tiên, thời gian và bộ nhớ là lớn nhất.
6. **Lỗi hệ thống ở một làn:** các làn khác không lấy test mới; cả bài là "Lỗi hệ thống" với lỗi của test nhỏ nhất.
7. **Hạn 60 giây cho test quá giờ:** tính gộp mọi làn, kiểm khi lấy test mới. Test đang chạy được chạy nốt.

Định dạng job và kết quả, giới hạn của từng test, sandbox và web không đổi.

## Điều bị coi là thất bại

- Kết quả của một bài khác nhau giữa chạy 1 suất và 4 suất (trừ bài sát giới hạn thời gian hoặc chạm hạn 60 giây).
- Bài này thấy file hoặc kết quả của bài khác, hoặc box, tiến trình, cgroup còn sót sau khi chấm.
- Bài nhỏ chấm chậm hơn trước.

## Kiểm chứng

- Test thất bại trước: bài 8 test, mỗi test ngủ 0,5 giây, xong dưới 2,5 giây (chạy lần lượt là 4 giây).
- Thứ tự kết quả đúng khi test sau xong trước test trước; hai test hỏng thì chi tiết theo test nhỏ hơn.
- Không bao giờ quá `SLOTS` bài chạy cùng lúc khi 4 bài nộp dồn (đếm tiến trình trong lúc chấm).
- Java (nhiều file class) và đề có checker chạy đúng ở làn phụ; bài quá giờ, quá bộ nhớ, lỗi khi chạy ở làn phụ dọn sạch.
- Checker lỗi ở giữa → "Lỗi hệ thống", bài sau vẫn chấm được; worker bị giết giữa lúc chạy nhiều làn → đúng một verdict cuối.
- Hạn 60 giây: test đơn vị với hạn nhỏ.
- Đủ bộ test Docker, web, Rust; chạy lại `npm run bench`, thêm dòng bài 20 test chậm, giữ báo cáo cũ.

## Không làm

Gộp sandbox vào worker, ghim CPU, ưu tiên giữa các bài, tự chọn số suất theo máy (đổi bằng biến `SLOTS`).

## Các quyết định tôi tự đưa ra

4 suất và 4 bài; ngưỡng 10 ms để mở làn; tối đa `SLOTS` làn mỗi bài; biên dịch cũng tính một suất.

## Rủi ro

- Bài nặng bộ nhớ có thể bị đo chậm thêm khoảng 8%, nên bài sát giới hạn dễ quá giờ hơn. Kỳ thi cần đo chặt thì đặt `SLOTS: 1`.
- Bộ nhớ: 4 suất × (1 GB + 128 MB của JVM) ≈ 4,5 GB; máy chủ nên có từ 8 GB cho Docker.
- Số đo lấy trên WSL2, chưa đo Linux thật.

## Bổ sung sau khi làm

- **Chia suất theo bài, không theo thứ tự đến của từng làn** (đổi mục 1): bài đang giữ ít suất hơn được trước, bằng nhau thì theo thứ tự
  đến. Xếp hàng theo làn làm bài nhanh nộp lúc đông phải chờ hơn 10 giây, vì mỗi test lại xếp sau mọi làn của bài chậm.
- Một làn giữ suất qua biên dịch và các test liên tiếp tới 500 ms, rồi trả và xếp hàng lại. Suất được trả trước khi chờ các làn khác.
- Biên dịch checker cũng tính một suất. Tối đa 5 làn mỗi bài (box lớn nhất sandbox nhận là 9999), kể cả khi `SLOTS` lớn hơn.
- Worker xóa box cũ trong `/var/lib/jsandbox` lúc khởi động: bị giết giữa chừng thì box còn nằm lại trong container.
- Một làn đã nhận test thì vẫn chạy test đó dù bài vừa có lỗi hệ thống hoặc hết hạn 60 giây.
- `SLOTS` tính cho một container worker. Bản sao file sang làn phụ nằm trong tmpfs, tối đa 256 MB mỗi box.
- Kết quả: Docker 88/88 hai lượt với 4 suất, 85/85 với 1 suất (bỏ 3 test thời gian), web 19/19, Rust 15 + 6.
- Benchmark: [trước](../../benchmarks/2026-11-30-wsl2-gd3.md), [sau](../../benchmarks/2026-11-30-wsl2.md). Java 954 → 472 ms, C++ 246 → 241,
  Python 106 → 107 (bài nhỏ không đổi). Bài 10 test, mỗi test ngủ 0,3 giây: 1365 ms, chạy lần lượt là hơn 3000 ms.
- Sau lần chạy cuối của bộ Docker chỉ sửa một test đơn vị cho khỏi phụ thuộc thời gian.
