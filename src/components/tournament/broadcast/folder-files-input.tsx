"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import type { FolderFile } from "@/lib/broadcast/folder-scan";
import { filesOfInput } from "./folder-access";

/** For browsers that cannot open a folder: the PGN files, chosen by hand, as often as needed. */
export function FolderFilesInput({ id, onFiles }: { id: string; onFiles: (files: FolderFile[]) => void }) {
  const t = useTranslations("broadcastFolder");
  return (
    <div className="space-y-2">
      <p role="note" className="rounded-md border p-2 text-sm">
        {t("unsupported")}
      </p>
      <Input
        id={id}
        type="file"
        multiple
        accept=".pgn"
        aria-label={t("chooseFiles")}
        className="max-w-xs"
        onChange={(e) => {
          const files = filesOfInput(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
