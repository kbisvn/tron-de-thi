import { NextFunction, Request, Response } from "express";

/**
 * Cloudflare ngắt kết nối (lỗi 524) nếu máy chủ im lặng khoảng 100 giây, trong khi phân tích một đề dài
 * có thể lâu hơn. Sau 20 giây chưa xong, gửi dần khoảng trắng (hợp lệ ở đầu JSON) để giữ kết nối.
 * Khi đó mã HTTP là 200 nên giao diện phải dựa vào trường "success".
 */
export function keepAliveJson(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "POST") return next();
  const sendJson = res.json.bind(res);
  const timer = setInterval(() => {
    if (!res.headersSent) {
      res.status(200);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
    }
    res.write(" ");
  }, 20000);
  res.on("close", () => clearInterval(timer));
  res.json = ((body: unknown) => {
    clearInterval(timer);
    if (!res.headersSent) return sendJson(body);
    res.end(JSON.stringify(body));
    return res;
  }) as Response["json"];
  next();
}
