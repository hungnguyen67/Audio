import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImagePlus } from "lucide-react";
import { ModalHeader } from "../../shared/ui/Modal/ModalChrome";
import { getStoryPhoto, removeStoryPhoto, setStoryPhoto } from "../../shared/lib/storyPhoto";
import { toast } from "../../shared/ui";
import "./cover-dialog.css";

const VIEW = 320; // the crop window, in CSS pixels
const OUT = 800; // the stored photo, in pixels
const MAX_ZOOM = 3;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function scaled(image, zoom) {
  const scale = Math.max(VIEW / image.el.naturalWidth, VIEW / image.el.naturalHeight) * zoom;
  return { w: image.el.naturalWidth * scale, h: image.el.naturalHeight * scale };
}

const centered = (size) => ({ x: (VIEW - size.w) / 2, y: (VIEW - size.h) / 2 });

/**
 * The cover editor. One square window over the photo: drag to reposition,
 * slide to zoom, save an 800px square crop. A photo replaces the generated
 * single-hue art everywhere the story's cover is drawn.
 */
export function CoverDialog({ story, onClose }) {
  const titleId = useId();
  const closeRef = useRef(null);
  const inputRef = useRef(null);
  const dragRef = useRef(null);
  const [image, setImage] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const hasPhoto = Boolean(getStoryPhoto(story.id));

  const size = useMemo(() => (image ? scaled(image, zoom) : { w: VIEW, h: VIEW }), [image, zoom]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // An existing photo opens already framed, so a replace keeps its crop feel.
  useEffect(() => {
    const photo = getStoryPhoto(story.id);
    if (!photo) return;
    let dead = false;
    const el = new Image();
    el.onload = () => {
      if (dead) return;
      const next = { el, url: photo };
      setImage(next);
      setPos(centered(scaled(next, 1)));
    };
    el.src = photo;
    return () => {
      dead = true;
    };
  }, [story.id]);

  useEffect(
    () => () => {
      if (image?.url?.startsWith("blob:")) URL.revokeObjectURL(image.url);
    },
    [image],
  );

  const pick = (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("That is not an image", "Pick a JPG, PNG or WebP file.");
      return;
    }
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => {
      const next = { el, url };
      setImage(next);
      setZoom(1);
      setPos(centered(scaled(next, 1)));
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      toast.error("Could not read that image", "Try another file.");
    };
    el.src = url;
  };

  const applyZoom = (value) => {
    const next = clamp(value, 1, MAX_ZOOM);
    if (image) {
      const before = scaled(image, zoom);
      const after = scaled(image, next);
      const ratio = after.w / before.w;
      setPos((current) => ({
        x: clamp(VIEW / 2 - (VIEW / 2 - current.x) * ratio, VIEW - after.w, 0),
        y: clamp(VIEW / 2 - (VIEW / 2 - current.y) * ratio, VIEW - after.h, 0),
      }));
    }
    setZoom(next);
  };

  const onPointerDown = (event) => {
    if (!image) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    setPos((current) => ({
      x: clamp(current.x + dx, VIEW - size.w, 0),
      y: clamp(current.y + dy, VIEW - size.h, 0),
    }));
  };

  const endDrag = (event) => {
    if (dragRef.current?.id !== event.pointerId) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const save = () => {
    if (!image) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0d0e11";
    ctx.fillRect(0, 0, OUT, OUT);
    const k = OUT / VIEW;
    ctx.drawImage(image.el, pos.x * k, pos.y * k, size.w * k, size.h * k);
    if (!setStoryPhoto(story.id, canvas.toDataURL("image/jpeg", 0.86))) {
      toast.error("Could not save the cover", "This browser is out of storage for photos.");
      return;
    }
    toast.success("Cover saved", `${story.title} now shows that photo.`);
    onClose();
  };

  const remove = () => {
    if (!removeStoryPhoto(story.id)) {
      toast.error("Could not remove the cover", "This browser refused the change.");
      return;
    }
    toast.success("Cover removed", `${story.title} is back to its generated art.`);
    onClose();
  };

  return createPortal(
    <div
      className="form-modal-backdrop cover-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="form-panel modal--shared-chrome cover-dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <ModalHeader
          eyebrow="Cover"
          title="Cover photo"
          titleId={titleId}
          onClose={onClose}
          closeRef={closeRef}
        />

        <div className="cover-dialog-body">
          <div
            className={`cover-frame${image ? " has-image" : " is-empty"}`}
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onClick={() => {
              if (!image) inputRef.current?.click();
            }}
            onKeyDown={(event) => {
              if (image || (event.key !== "Enter" && event.key !== " ")) return;
              event.preventDefault();
              inputRef.current?.click();
            }}
            role={image ? undefined : "button"}
            tabIndex={image ? undefined : 0}
            aria-label={image ? undefined : "Choose a cover photo"}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              pick(event.dataTransfer.files?.[0]);
            }}
          >
            {image ? (
              <img
                className="cover-frame-img"
                src={image.url}
                alt=""
                draggable={false}
                style={{ width: size.w, height: size.h, transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
              />
            ) : (
              <div className="cover-drop">
                <ImagePlus size={22} strokeWidth={1.6} aria-hidden="true" />
                <p className="cover-drop-title">Drop a photo here</p>
                <p className="cover-drop-hint">JPG, PNG or WebP</p>
              </div>
            )}
            <span className="cover-grid" aria-hidden="true" />
          </div>

          <div className={`cover-tools${image ? "" : " is-off"}`}>
            <span className="cover-tools-label">Zoom</span>
            <input
              type="range"
              min="1"
              max={MAX_ZOOM}
              step="0.01"
              value={zoom}
              onChange={(event) => applyZoom(Number(event.target.value))}
              disabled={!image}
              aria-label="Zoom the photo"
            />
            <button
              type="button"
              className="cover-replace"
              onClick={() => inputRef.current?.click()}
              hidden={!image}
            >
              Replace
            </button>
          </div>

          <p className="cover-hint">
            {image
              ? "Drag the photo to choose what the square crop keeps."
              : "A photo replaces the generated cover everywhere this story appears."}
          </p>

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="visually-hidden"
            onChange={(event) => {
              pick(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </div>

        <footer className="form-footer">
          <div className="form-footer-row">
            {hasPhoto ? (
              <button type="button" className="cover-remove" onClick={remove}>
                Remove photo
              </button>
            ) : (
              <span className="cover-note">{image ? "Not saved yet" : "Generated art until a photo is added"}</span>
            )}
            <div className="form-footer-buttons">
              <button type="button" className="btn modal-action-button btn-outline" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn modal-action-button btn-dark"
                onClick={save}
                disabled={!image}
              >
                Save cover
              </button>
            </div>
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
