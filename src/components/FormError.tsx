// 通知と画面のエラーは開いたダイアログの背後に隠れる。操作の失敗は、押したボタンのそばでも伝える。
export function FormError({ message }: { message: string | undefined }) {
  return message ? (
    <p role="alert" className="form-message form-message-danger">
      {message}
    </p>
  ) : null;
}
