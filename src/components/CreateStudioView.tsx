import React, { useRef, useState } from 'react';
import {
  Film,
  ImagePlus,
  MapPin,
  RotateCcw,
  Sliders,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { apiFetch, uploadFiles } from '../lib/api';

interface MediaDraft {
  id: string;
  file: File;
  previewUrl: string;
  mediaType: 'image' | 'video';
}

interface PhotoGrade {
  presetName: string;
  rationale: string;
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  hueRotate: number;
  vignette: number;
}

const DEFAULT_GRADE: PhotoGrade = {
  presetName: 'Original',
  rationale: '',
  brightness: 100,
  contrast: 100,
  saturate: 100,
  sepia: 0,
  hueRotate: 0,
  vignette: 0,
};

interface CreateStudioViewProps {
  initialKind?: 'post' | 'reel' | 'story';
  onPublished: (kind: 'post' | 'reel' | 'story') => void;
  onToast: (msg: string) => void;
}

export function CreateStudioView({
  initialKind = 'post',
  onPublished,
  onToast,
}: CreateStudioViewProps) {
  const [kind, setKind] = useState<'post' | 'reel' | 'story'>(initialKind);
  const [media, setMedia] = useState<MediaDraft[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [caption, setCaption] = useState('');
  const [locationName, setLocationName] = useState('');
  const [publishing, setPublishing] = useState(false);

  // AI Photo Editor state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [grade, setGrade] = useState<PhotoGrade>(DEFAULT_GRADE);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const mapped: MediaDraft[] = files.slice(0, 8).map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      mediaType: file.type.startsWith('video/') ? 'video' : 'image',
    }));

    setMedia((prev) => [...prev, ...mapped].slice(0, 8));
    setGrade(DEFAULT_GRADE);
    e.target.value = '';
  };

  const removeMedia = (idx: number) => {
    setMedia((prev) => prev.filter((_, i) => i !== idx));
    setActiveIdx(0);
  };

  const activeItem = media[activeIdx] || null;

  const isGradeModified =
    grade.brightness !== 100 ||
    grade.contrast !== 100 ||
    grade.saturate !== 100 ||
    grade.sepia !== 0 ||
    grade.hueRotate !== 0 ||
    grade.vignette !== 0;

  const filterCss = `brightness(${grade.brightness}%) contrast(${grade.contrast}%) saturate(${grade.saturate}%) sepia(${grade.sepia}%) hue-rotate(${grade.hueRotate}deg)`;

  const handleAiPhotoEdit = async () => {
    if (!activeItem || activeItem.mediaType !== 'image') {
      onToast('Select a photo first to use AI Photo Editing.');
      return;
    }
    setAiLoading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(activeItem.file);
      });

      const res = await apiFetch<{
        plan: PhotoGrade & {
          suggestedCaption?: string;
          suggestedHashtags?: string[];
        };
      }>('/api/ai/photo-edit', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: activeItem.file.type || 'image/jpeg',
          instruction:
            aiPrompt.trim() || 'Editorial film look with rich depth and clean contrast',
        }),
      });

      setGrade({
        presetName: res.plan.presetName,
        rationale: res.plan.rationale,
        brightness: res.plan.brightness,
        contrast: res.plan.contrast,
        saturate: res.plan.saturate,
        sepia: res.plan.sepia,
        hueRotate: res.plan.hueRotate,
        vignette: res.plan.vignette,
      });

      if (!caption.trim() && res.plan.suggestedCaption) {
        const tags = (res.plan.suggestedHashtags || [])
          .map((t) => `#${t.replace(/^#/, '')}`)
          .join(' ');
        setCaption(`${res.plan.suggestedCaption}${tags ? `\n\n${tags}` : ''}`);
      }
      onToast(`Applied AI preset: ${res.plan.presetName}`);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'AI photo edit failed.');
    } finally {
      setAiLoading(false);
    }
  };

  async function bakeGradedImage(file: File): Promise<File> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);

        ctx.filter = filterCss;
        ctx.drawImage(img, 0, 0, width, height);
        ctx.filter = 'none';

        if (grade.vignette > 0) {
          const rad = ctx.createRadialGradient(
            width / 2,
            height / 2,
            width * 0.25,
            width / 2,
            height / 2,
            Math.max(width, height) * 0.72
          );
          rad.addColorStop(0, 'rgba(0,0,0,0)');
          rad.addColorStop(1, `rgba(0,0,0,${(grade.vignette / 100) * 0.85})`);
          ctx.fillStyle = rad;
          ctx.fillRect(0, 0, width, height);
        }

        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            resolve(
              new File([blob], file.name.replace(/\.[^.]+$/, '') + '-edited.jpg', {
                type: 'image/jpeg',
              })
            );
          },
          'image/jpeg',
          0.9
        );
      };
      img.onerror = () => resolve(file);
      img.src = URL.createObjectURL(file);
    });
  }

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === 'story' && media.length === 0) {
      onToast('Stories require a photo or video.');
      return;
    }
    if (!caption.trim() && media.length === 0) {
      onToast('Add a caption or media file before publishing.');
      return;
    }

    setPublishing(true);
    try {
      const filesToUpload: File[] = [];
      for (let i = 0; i < media.length; i++) {
        const item = media[i];
        if (item.mediaType === 'image' && i === activeIdx && isGradeModified) {
          filesToUpload.push(await bakeGradedImage(item.file));
        } else {
          filesToUpload.push(item.file);
        }
      }

      const uploaded = filesToUpload.length > 0 ? await uploadFiles(filesToUpload) : [];

      if (kind === 'story') {
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaUrl: uploaded[0].url,
            mediaType: uploaded[0].mediaType === 'video' ? 'video' : 'image',
            caption: caption.trim(),
          }),
        });
        onToast('24-hour story published.');
      } else {
        await apiFetch('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            postType: kind,
            caption: caption.trim(),
            locationName: locationName.trim(),
            mediaUrls: uploaded.map((u) => u.url),
            mediaTypes: uploaded.map((u) => (u.mediaType === 'video' ? 'video' : 'image')),
          }),
        });
        onToast(kind === 'reel' ? 'Short reel published.' : 'Post published to N.');
      }

      setMedia([]);
      setCaption('');
      setLocationName('');
      setGrade(DEFAULT_GRADE);
      onPublished(kind);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Publishing failed.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-24 lg:pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            Create Studio
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload photos or videos, grade with Gemini AI, and publish to your network.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 self-start">
          {(['post', 'reel', 'story'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setKind(tab)}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                kind === tab
                  ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab === 'story' ? '24h Story' : tab}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handlePublish} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Media Preview & Upload Canvas */}
        <div className="lg:col-span-7 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            multiple={kind === 'post'}
            onChange={handleSelectFiles}
            className="hidden"
          />

          {activeItem ? (
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-white/10 aspect-[4/3] flex items-center justify-center">
              {activeItem.mediaType === 'video' ? (
                <video
                  src={activeItem.previewUrl}
                  controls
                  className="w-full h-full object-contain"
                />
              ) : (
                <>
                  <img
                    src={activeItem.previewUrl}
                    alt="Preview"
                    style={{ filter: filterCss }}
                    className="w-full h-full object-contain transition-all duration-150"
                  />
                  {grade.vignette > 0 && (
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background: `radial-gradient(circle, transparent 40%, rgba(0,0,0,${
                          (grade.vignette / 100) * 0.85
                        }) 100%)`,
                      }}
                    />
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => removeMedia(activeIdx)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black"
                aria-label="Remove media"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-[#11151E] hover:border-blue-600 transition-colors flex flex-col items-center justify-center gap-3 p-6 text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                {kind === 'reel' ? (
                  <Film className="w-6 h-6" />
                ) : (
                  <ImagePlus className="w-6 h-6" />
                )}
              </div>
              <div>
                <div className="font-display font-semibold text-base text-slate-950 dark:text-white">
                  Upload photos or videos
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Up to 8 files (JPEG, PNG, WebP, MP4, WebM · max 25MB each)
                </p>
              </div>
            </button>
          )}

          {media.length > 0 && (
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {media.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveIdx(i)}
                  className={`relative w-16 h-16 rounded-xl overflow-hidden shrink-0 border-2 ${
                    i === activeIdx
                      ? 'border-blue-600'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  {m.mediaType === 'video' ? (
                    <div className="w-full h-full bg-slate-900 flex items-center justify-center text-white">
                      <Film className="w-5 h-5" />
                    </div>
                  ) : (
                    <img src={m.previewUrl} alt="" className="w-full h-full object-cover" />
                  )}
                </button>
              ))}
              {kind === 'post' && media.length < 8 && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-16 h-16 rounded-xl border border-dashed border-slate-300 dark:border-white/20 flex items-center justify-center text-slate-500 hover:border-blue-600 shrink-0"
                >
                  <Upload className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* AI Photo Editor Panel */}
          {activeItem?.mediaType === 'image' && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-white">
                    AI Photo Grading Studio
                  </h2>
                </div>
                {isGradeModified && (
                  <button
                    type="button"
                    onClick={() => setGrade(DEFAULT_GRADE)}
                    className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Describe mood (e.g. 'Moody Tokyo Leica monochrome', 'Warm golden hour')"
                  className="flex-1 h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={handleAiPhotoEdit}
                  className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap disabled:opacity-60"
                >
                  {aiLoading ? 'Analyzing...' : 'AI Enhance'}
                </button>
              </div>

              {grade.rationale && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-white">{grade.presetName}:</strong>{' '}
                  {grade.rationale}
                </p>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-1">
                {(
                  [
                    ['Brightness', 'brightness', 70, 140],
                    ['Contrast', 'contrast', 70, 150],
                    ['Saturation', 'saturate', 0, 170],
                    ['Warmth', 'sepia', 0, 60],
                    ['Vignette', 'vignette', 0, 70],
                  ] as const
                ).map(([label, key, min, max]) => (
                  <label key={key} className="space-y-1">
                    <div className="flex justify-between text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Sliders className="w-3 h-3" />
                        {label}
                      </span>
                      <span className="font-mono tabular-nums">{grade[key]}</span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={grade[key]}
                      onChange={(e) =>
                        setGrade((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Details & Publish Column */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Caption · supports #hashtags and @mentions
              </label>
              <textarea
                rows={5}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Write a story behind your frame..."
                className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
              />
            </div>

            {kind !== 'story' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Location (optional)
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={locationName}
                    onChange={(e) => setLocationName(e.target.value)}
                    placeholder="Tokyo, Japan"
                    className="w-full h-11 pl-9 pr-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={publishing}
              className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm transition-colors disabled:opacity-60"
            >
              {publishing
                ? 'Publishing...'
                : kind === 'story'
                  ? 'Publish 24-Hour Story'
                  : kind === 'reel'
                    ? 'Publish Short Reel'
                    : 'Publish Post'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
