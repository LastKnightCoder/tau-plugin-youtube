import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Select } from "@tau/ui";
import { useI18n, type AudioPickerProps, type VideoPickerProps } from "@tau/plugins";
import { messages } from "./i18n";
import {
  isYoutubeUrl,
  readConfig,
  resolveYoutubeAudio,
  resolveYoutubeVideo,
  type YoutubeResolved,
} from "./provider";

function YoutubeMediaPicker({
  mode,
  context,
  config: rawConfig,
  openSettings,
  initialUrl = "",
  embedded = false,
  setLocked,
  onConfirm,
  onCancel,
}: (VideoPickerProps | AudioPickerProps) & { mode: "video" | "audio" }) {
  const { t } = useI18n(messages);
  const isAudio = mode === "audio";
  const config = useMemo(() => readConfig(rawConfig), [rawConfig]);
  const [url, setUrl] = useState(initialUrl);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<YoutubeResolved | null>(null);
  const [variant, setVariant] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setLocked?.(analyzing || submitting);
  }, [analyzing, submitting, setLocked]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  const reset = () => {
    abortRef.current?.abort();
    setResolved(null);
    setVariant(0);
    setError(null);
  };

  const analyze = async () => {
    const trimmed = url.trim();
    if (!trimmed) {
      setError(t("picker.empty"));
      return;
    }
    if (!isYoutubeUrl(trimmed)) {
      setError(t("picker.invalid"));
      return;
    }
    const extractor = context.services.videoExtractor;
    if (!extractor) {
      setError(t("picker.unavailable"));
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAnalyzing(true);
    setError(null);
    try {
      const info: YoutubeResolved = isAudio
        ? await resolveYoutubeAudio(trimmed, config, extractor.probe, controller.signal).then(
            audio => ({
              title: audio.title,
              ...(audio.cover ? { cover: audio.cover } : {}),
              variants: [{ label: "", ref: audio.ref }],
              defaultVariant: 0,
            })
          )
        : await resolveYoutubeVideo(trimmed, config, extractor.probe, controller.signal);
      if (controller.signal.aborted) return;
      setResolved(info);
      setVariant(info.defaultVariant);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) setAnalyzing(false);
    }
  };

  const confirm = async () => {
    if (!resolved) return;
    const chosen = resolved.variants[variant] ?? resolved.variants[0];
    if (!chosen) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm({
        items: [
          {
            title: resolved.title,
            ...(resolved.cover ? { cover: resolved.cover } : {}),
            url: url.trim(),
            ref: chosen.ref,
          },
        ],
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSubmitting(false);
    }
  };

  if (resolved) {
    return (
      <div className="flex flex-col gap-3.5">
        <div className="border-line-1 bg-surface-subtle rounded-tau-md flex items-center gap-3 border p-2.5">
          {resolved.cover && (
            <img
              src={resolved.cover}
              alt={resolved.title}
              referrerPolicy="no-referrer"
              className="rounded-tau-sm h-[54px] w-24 shrink-0 object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-ink-1 truncate text-[13.5px] font-semibold" title={resolved.title}>
              {resolved.title}
            </div>
            <div className="text-ink-3 text-[12px]">YouTube</div>
          </div>
          <Button size="sm" variant="ghost" disabled={submitting} onClick={reset}>
            {t("picker.change")}
          </Button>
        </div>

        {!isAudio && resolved.variants.length > 1 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-ink-2 text-[12px] font-medium">{t("picker.quality")}</span>
            <Select
              aria-label={t("picker.quality")}
              value={variant}
              onValueChange={value => setVariant(value)}
              options={resolved.variants.map((item, index) => ({
                value: index,
                label: item.hint ? `${item.label} · ${item.hint}` : item.label,
              }))}
            />
          </div>
        )}

        {error && <p className="text-danger m-0 text-[12.5px]">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          {!embedded && (
            <Button size="sm" variant="secondary" disabled={submitting} onClick={onCancel}>
              {t("picker.cancel")}
            </Button>
          )}
          <Button size="sm" variant="primary" loading={submitting} onClick={() => void confirm()}>
            {t(isAudio ? "picker.audio.confirm" : "picker.confirm")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      <label className="flex flex-col gap-1.5">
        <span className="text-ink-2 text-[12px] font-medium">{t("picker.urlLabel")}</span>
        <Input
          type="url"
          value={url}
          disabled={analyzing}
          placeholder="https://www.youtube.com/watch?v=..."
          onChange={event => {
            setUrl(event.target.value);
            if (error) setError(null);
          }}
          onKeyDown={event => {
            if (event.key === "Enter" && !analyzing) void analyze();
          }}
        />
      </label>

      {error && (
        <div className="border-danger/25 bg-danger-soft text-danger rounded-tau-sm flex items-center justify-between gap-2 border px-3 py-2 text-[12.5px]">
          <span className="min-w-0 flex-1">{error}</span>
          <Button size="sm" variant="secondary" onClick={openSettings}>
            {t("picker.proxySettings")}
          </Button>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        {!embedded && (
          <Button size="sm" variant="secondary" disabled={analyzing} onClick={onCancel}>
            {t("picker.cancel")}
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          loading={analyzing}
          disabled={!url.trim()}
          onClick={() => void analyze()}
        >
          {t(isAudio ? "picker.audio.analyze" : "picker.analyze")}
        </Button>
      </div>
    </div>
  );
}

export function YoutubePicker(props: VideoPickerProps) {
  return <YoutubeMediaPicker {...props} mode="video" />;
}

export function YoutubeAudioPicker(props: AudioPickerProps) {
  return <YoutubeMediaPicker {...props} mode="audio" />;
}
