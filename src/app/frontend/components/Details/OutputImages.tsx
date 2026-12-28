import { Maximize, X } from "lucide-react";
import { type MouseEvent, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { IconButton } from "../ui";
const gallery = css({
    alignItems: "start",
    display: "flex",
    flexWrap: "wrap",
    gap: "2",
  }),
  trigger = css({
    _focusVisible: { layerStyle: "focusRing" },
    cursor: "zoom-in",
    maxWidth: "full",
    minWidth: "0",
  }),
  single = css({ maxHeight: "toolImage" }),
  thumbnail = css({ maxHeight: "toolThumbnail" }),
  viewer = css({
    background: "bg.canvas",
    color: "fg.default",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gridTemplateRows: "auto minmax(0, 1fr)",
    height: "viewport",
    maxHeight: "none",
    maxWidth: "none",
    paddingBlockEnd: "safeAreaBlockEnd",
    paddingBlockStart: "safeAreaBlockStart",
    paddingInlineEnd: "safeAreaInlineEnd",
    paddingInlineStart: "safeAreaInlineStart",
    width: "full",
  }),
  toolbar = css({
    display: "flex",
    gap: "1",
    justifyContent: "end",
    padding: "1",
  }),
  canvas = css({
    alignItems: "safe center",
    display: "flex",
    justifyContent: "safe center",
    overflow: "auto",
    overscrollBehavior: "contain",
  }),
  fit = css({ height: "full", objectFit: "contain", width: "full" }),
  natural = css({ flexShrink: 0, maxWidth: "none" });
export function OutputImages({ images }: { images: { offset: number; src: string }[] }) {
  const { t } = useTranslation("conversation"),
    [preview, setPreview] = useState<string>(),
    open = useCallback(
      (event: MouseEvent<HTMLButtonElement>) => {
        setPreview(images[Number(event.currentTarget.value)]?.src);
      },
      [images, setPreview],
    ),
    close = useCallback(() => setPreview(undefined), [setPreview]);
  return (
    <div className={gallery}>
      {images.map(({ offset, src }, index) => (
        <button
          aria-haspopup="dialog"
          aria-label={t("image.open", { index: index + 1 })}
          className={trigger}
          key={offset}
          onClick={open}
          type="button"
          value={index}
        >
          <img alt="" className={images.length === 1 ? single : thumbnail} src={src} />
        </button>
      ))}
      {preview && <ImageViewer src={preview} onClose={close} />}
    </div>
  );
}
function showViewer(dialog: HTMLDialogElement | null) {
  dialog?.showModal();
}
function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  const { t } = useTranslation("conversation"),
    [original, setOriginal] = useState(false),
    toggleSize = useCallback(() => setOriginal((current) => !current), [setOriginal]),
    resize = t(original ? "image.fit" : "image.original");
  return (
    <dialog aria-label={t("image.preview")} className={viewer} onClose={onClose} ref={showViewer}>
      <form className={toolbar} method="dialog">
        <IconButton
          aria-label={resize}
          onClick={toggleSize}
          title={resize}
          type="button"
          visual="ghost"
        >
          {original ? <Maximize /> : t("image.scale")}
        </IconButton>
        <IconButton
          aria-label={t("image.close")}
          title={t("image.close")}
          type="submit"
          visual="ghost"
        >
          <X />
        </IconButton>
      </form>
      <div className={canvas}>
        <img alt={t("image.preview")} className={original ? natural : fit} src={src} />
      </div>
    </dialog>
  );
}
