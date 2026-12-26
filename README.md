# Online Test — MVP Trắc nghiệm Tiếng Anh

Trang web tĩnh gọn nhẹ để luyện tập trắc nghiệm tiếng Anh, hỗ trợ:
- **2 chế độ**:
  - **Practice Mode (Luyện tập)**: Chọn đáp án xong hiện ngay đúng/sai và lời giải thích.
  - **Exam Mode (Kiểm tra)**: Làm hết cả bài rồi nộp mới xem điểm và đáp án chi tiết.
- **3 dạng câu hỏi**:
  - Câu hỏi trắc nghiệm đơn (`"type": "single"`).
  - Bài đọc hiểu (`"type": "passage"`): đoạn văn hiển thị song song bên trái, câu hỏi bên phải.
  - Viết lại câu / viết câu từ từ gợi ý (`"type": "rewrite"`): hỗ trợ `prompt`, `starter` (không bắt buộc) và mảng `answers` chứa nhiều đáp án chấp nhận.
- Đánh dấu câu phân vân (flag), điều hướng nhanh giữa các câu, lọc xem lại (Tất cả / Sai & Bỏ qua / Đã đánh dấu).
- Tự động lưu tiến độ và điểm cao nhất trên `localStorage`.
- Phím tắt: `A–D` hoặc `1–4` chọn đáp án, `← / →` chuyển câu, `F` đánh dấu.

## Cách thêm bộ đề mới

1. Tạo file JSON mới trong thư mục `data/`, ví dụ `data/my-quiz.json`:

```json
{
  "id": "my-quiz-1",
  "title": "My English Quiz",
  "description": "Mô tả ngắn về bộ đề",
  "level": "B1",
  "items": [
    {
      "id": "q1",
      "type": "single",
      "question": "She ______ to London last year.",
      "options": ["go", "goes", "went", "gone"],
      "answer": 2,
      "explanation": "Dùng quá khứ đơn với 'last year'."
    },
    {
      "id": "p1",
      "type": "passage",
      "title": "Passage Title",
      "passage": [
        "Paragraph 1...",
        "Paragraph 2..."
      ],
      "questions": [
        {
          "id": "p1-q1",
          "question": "What is the main idea of the passage?",
          "options": ["Option A", "Option B", "Option C", "Option D"],
          "answer": 0,
          "explanation": "Giải thích ngắn (không bắt buộc)."
        }
      ]
    }
  ]
}
```

> Lưu ý: `answer` là chỉ số bắt đầu từ `0` (`0 = A`, `1 = B`, `2 = C`, `3 = D`).

2. Khai báo bộ đề mới vào `data/index.json`:

```json
{
  "id": "my-quiz-1",
  "file": "my-quiz.json",
  "title": "My English Quiz",
  "description": "Mô tả ngắn về bộ đề",
  "level": "B1",
  "questionCount": 2,
  "passageCount": 1
}
```

## Chạy thử ở máy (local)

Vì web tải dữ liệu JSON bằng `fetch()`, hãy mở qua một local server thay vì nhấp đúp file `index.html`:

```powershell
python -m http.server 8000
```

Sau đó mở `http://localhost:8000`.

## Deploy lên GitHub Pages

1. Push code lên nhánh `main` của repository `https://github.com/mihQunag/ONLINE_TEST`.
2. Vào **Settings → Pages** trên GitHub.
3. Ở mục **Build and deployment → Source**, chọn **Deploy from a branch**.
4. Chọn nhánh `main`, thư mục `/ (root)` rồi bấm **Save**.
5. Sau khoảng 1 phút, trang web sẽ chạy tại: `https://mihqunag.github.io/ONLINE_TEST/`.
