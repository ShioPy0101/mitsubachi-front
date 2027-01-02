import { checkDriveItemName, uploadFile } from "./api";
import { isNameConflict } from "./driveItemFormat";

// 同時に進む4件が同じ名前を取り合っても、毎回1件は保存できるので足りる。
const MAX_ATTEMPTS = 5;

/**
 * 同名のファイルがあれば、番号を付けた空きの名前で保存する。利用者に名前を尋ねない画面のためのもの。
 *
 * サーバーは同名を拒否して候補を返すだけで、自動では改名しない。大きなファイルを送り終えてから拒否されないよう、
 * 送る前に空きを確かめる。確かめた後にほかのアップロードが名前を取ったときだけ、選び直して送り直す。
 */
export async function uploadWithAutoRename(
  input: Omit<Parameters<typeof uploadFile>[0], "nameConflictAction" | "uploadPolicy">,
) {
  for (let attempt = 1; ; attempt += 1) {
    // 候補に番号を重ねないよう、選び直すときも元の名前から探す。
    const check = await checkDriveItemName({
      organizationId: input.organizationId,
      name: input.name,
      itemType: "file",
      parentId: input.parentId,
      extension: input.file.name.includes(".")
        ? input.file.name.slice(input.file.name.lastIndexOf(".") + 1).toLowerCase()
        : undefined,
    });
    input.signal?.throwIfAborted();
    try {
      return await uploadFile({
        ...input,
        name: check.conflict?.suggested_name ?? input.name,
      });
    } catch (error) {
      if (!isNameConflict(error) || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}
