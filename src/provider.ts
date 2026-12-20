import type {
  AudioInstance,
  AudioRef,
  JsonValue,
  PluginServices,
  SelectedAudioItem,
  SelectedVideoItem,
  VideoFormat,
  VideoInstance,
  VideoRef,
} from "@tau/plugins";

export interface YoutubeConfig {
  proxy?: string;
}

export interface YoutubeVariant {
  label: string;
  hint?: string;
  ref: VideoRef;
}

export interface YoutubeResolved {
  title: string;
  cover?: string;
  variants: readonly YoutubeVariant[];
  defaultVariant: number;
}

export interface YoutubeAudioResolved {
  title: string;
  cover?: string;
  ref: AudioRef;
}

export type YoutubeAudioInstance = AudioInstance & Required<Pick<AudioInstance, "getCaptions">>;

type Probe = PluginServices["videoExtractor"]["probe"];
type GetCaptions = PluginServices["videoExtractor"]["getCaptions"];

export function readConfig(value: JsonValue): YoutubeConfig {
  const proxy =
    value && typeof value === "object" && !Array.isArray(value) && typeof value.proxy === "string"
      ? value.proxy.trim()
      : "";
  return proxy ? { proxy } : {};
}

export function isYoutubeUrl(url: string): boolean {
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    return (
      host === "youtu.be" ||
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "yewtu.be" ||
      host.endsWith(".yewtu.be")
    );
  } catch {
    return false;
  }
}

/** 历史数据中格式可能保存为对象（含 id）或格式 ID 字符串。 */
function formatId(value: JsonValue | undefined): string | undefined {
  if (typeof value === "string") return value || undefined;
  if (value && typeof value === "object" && !Array.isArray(value) && typeof value.id === "string")
    return value.id || undefined;
  return undefined;
}

function readRef(ref: VideoRef) {
  const url = typeof ref.url === "string" ? ref.url.trim() : "";
  if (!url) throw new Error("缺少 YouTube 视频链接，请重新添加视频");
  return { url, video: formatId(ref.videoStream), audio: formatId(ref.audioStream) };
}

function readAudioRef(ref: AudioRef) {
  const url = typeof ref.url === "string" ? ref.url.trim() : "";
  if (!url || !isYoutubeUrl(url)) throw new Error("缺少有效的 YouTube 音频链接，请重新添加音频");
  const page = new URL(url);
  if (!/^https?:$/.test(page.protocol) || page.username || page.password || page.port) {
    throw new Error("YouTube 音频链接无效，请重新添加音频");
  }
  page.protocol = "https:";
  page.hash = "";
  return { url: page.href, audio: formatId(ref.audioStream) };
}

const byQuality = (a: VideoFormat, b: VideoFormat) =>
  (b.height ?? 0) - (a.height ?? 0) ||
  (b.fps ?? 0) - (a.fps ?? 0) ||
  (b.bitrate ?? 0) - (a.bitrate ?? 0);

/** 同分辨率优先可按分段索引播放的 MP4 与 M4A。 */
export function buildVariants(url: string, formats: readonly VideoFormat[]): YoutubeVariant[] {
  const audio = formats
    .filter(format => format.audioOnly)
    .sort(
      (a, b) =>
        Number(b.ext === "m4a") - Number(a.ext === "m4a") || (b.bitrate ?? 0) - (a.bitrate ?? 0)
    )[0];
  const separate = formats.filter(format => format.videoOnly);
  const videos = (separate.length && audio ? separate : formats.filter(f => !f.audioOnly)).sort(
    (a, b) =>
      (b.height ?? 0) - (a.height ?? 0) ||
      Number(b.ext === "mp4") - Number(a.ext === "mp4") ||
      byQuality(a, b)
  );
  const seen = new Set<number>();
  const variants: YoutubeVariant[] = [];
  for (const video of videos) {
    const height = video.height ?? 0;
    if (seen.has(height)) continue;
    seen.add(height);
    const fps = video.fps && video.fps > 30 ? String(Math.round(video.fps)) : "";
    variants.push({
      label: height ? `${height}p${fps}` : video.note || video.id,
      hint: video.ext?.toUpperCase(),
      ref: {
        url,
        videoStream: video.id,
        ...(video.videoOnly && audio ? { audioStream: audio.id } : {}),
      },
    });
  }
  return variants;
}

export async function resolveYoutubeVideo(
  url: string,
  config: YoutubeConfig,
  probe: Probe,
  signal: AbortSignal
): Promise<YoutubeResolved> {
  const info = await probe(url, { proxy: config.proxy, signal });
  const variants = buildVariants(url, info.formats);
  if (!variants.length) throw new Error("未找到可下载的视频格式");
  return {
    title: info.title,
    ...(info.cover ? { cover: info.cover } : {}),
    variants,
    defaultVariant: 0,
  };
}

export function buildAudioRef(url: string, formats: readonly VideoFormat[]): AudioRef | null {
  if (!formats.length) return null;
  const audio = formats
    .filter(format => format.audioOnly)
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
  return {
    url,
    ...(audio ? { audioStream: audio.id } : {}),
  };
}

export async function resolveYoutubeAudio(
  url: string,
  config: YoutubeConfig,
  probe: Probe,
  signal: AbortSignal
): Promise<YoutubeAudioResolved> {
  const pageUrl = readAudioRef({ url }).url;
  const info = await probe(pageUrl, { proxy: config.proxy, signal });
  const ref = buildAudioRef(pageUrl, info.formats);
  if (!ref) throw new Error("未找到可下载的音频格式");
  return {
    title: info.title,
    ...(info.cover ? { cover: info.cover } : {}),
    ref,
  };
}

export function createYoutubeInstance(value: JsonValue, probe: Probe, getCaptions: GetCaptions) {
  const config = readConfig(value);
  return {
    matches: isYoutubeUrl,
    async resolveUrl(url, signal): Promise<SelectedVideoItem> {
      const resolved = await resolveYoutubeVideo(url, config, probe, signal);
      const chosen = resolved.variants[resolved.defaultVariant] ?? resolved.variants[0];
      return {
        title: resolved.title,
        ...(resolved.cover ? { cover: resolved.cover } : {}),
        url,
        ref: chosen.ref,
      };
    },
    cacheKey(ref) {
      const { url, video, audio } = readRef(ref);
      return [url, video ?? "best", audio ?? ""].join("|");
    },
    async getQualities(ref, signal, options) {
      const { url, video } = readRef(ref);
      const { formats, duration } = await probe(url, { proxy: config.proxy, signal });
      const audioTrack = (f: VideoFormat) =>
        f.audioOnly && f.ext === "m4a" && f.stream?.audioCodec?.startsWith("mp4a.");
      const separate = duration && duration > 0 && formats.some(audioTrack);
      const playable = formats.filter(f => {
        if (f.audioOnly) return audioTrack(f);
        const codec = f.stream?.videoCodec?.split(".")[0];
        if (f.ext !== "mp4" || !codec || codec === "none") return false;
        if (f.videoOnly) return separate && options.dashCodecs.includes(codec);
        return (
          (codec === "avc1" || options.dashCodecs.includes(codec)) &&
          f.stream?.audioCodec?.startsWith("mp4a.")
        );
      });
      const tracks = buildVariants(url, playable);
      for (const item of buildVariants(
        url,
        playable.filter(f => !f.videoOnly && !f.audioOnly)
      )) {
        if (!tracks.some(t => t.label === item.label)) tracks.push(item);
      }
      return tracks.map(item => ({ ...item, current: item.ref.videoStream === video }));
    },
    async getPlayback(ref, _signal) {
      const { url, video, audio } = readRef(ref);
      return {
        kind: "extract",
        canDownload: true,
        url,
        ...(video ? { videoFormat: video } : {}),
        ...(audio ? { audioFormat: audio } : {}),
        ...(config.proxy ? { proxy: config.proxy } : {}),
      };
    },
    getCaptions(ref, signal) {
      return getCaptions(readRef(ref).url, { proxy: config.proxy, signal });
    },
  } satisfies VideoInstance;
}

export function createYoutubeAudioInstance(
  value: JsonValue,
  probe: Probe,
  getCaptions: GetCaptions
): YoutubeAudioInstance {
  const config = readConfig(value);
  return {
    matches: isYoutubeUrl,
    async resolveUrl(url, signal): Promise<SelectedAudioItem> {
      const resolved = await resolveYoutubeAudio(url, config, probe, signal);
      return {
        title: resolved.title,
        ...(resolved.cover ? { cover: resolved.cover } : {}),
        url,
        ref: resolved.ref,
      };
    },
    async getPlayback(ref) {
      const { url, audio } = readAudioRef(ref);
      return {
        kind: "extract",
        url,
        ...(audio ? { audioFormat: audio } : {}),
        ...(config.proxy ? { proxy: config.proxy } : {}),
      };
    },
    getCaptions(ref, signal) {
      return getCaptions(readAudioRef(ref).url, { proxy: config.proxy, signal });
    },
  };
}
