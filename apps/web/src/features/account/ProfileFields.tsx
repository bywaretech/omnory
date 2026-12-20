import type { AccountProfile } from '@omnory/api-client';
import { Button } from '@omnory/ui';
import { Camera, Shuffle, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  AVATAR_BACKGROUNDS,
  AVATAR_PATTERNS,
  Avatar,
  GeneratedArt,
  defaultAvatar,
  formatAvatar,
  isPhoto,
  parseAvatar,
  randomAvatar,
  type GeneratedAvatar,
} from './avatar';

async function profilePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error('invalid');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context || !image.naturalWidth || !image.naturalHeight) throw new Error('invalid');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfileFields({
  value,
  onChange,
  fallbackKey,
  disabled = false,
  onBusy,
}: {
  value: AccountProfile;
  onChange: (value: AccountProfile) => void;
  fallbackKey: string;
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const t = useT();
  const id = useId();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const photo = isPhoto(value.avatar);
  const [last, setLast] = useState<GeneratedAvatar>(
    () => parseAvatar(value.avatar) ?? defaultAvatar(fallbackKey),
  );
  const spec = parseAvatar(value.avatar) ?? last;
  const off = disabled || loading;
  const choose = (next: GeneratedAvatar) => {
    setLast(next);
    setError(false);
    onChange({ ...value, avatar: formatAvatar(next) });
  };
  const names = t.m.account.profile;

  return (
    <>
      <div className="avatar-editor">
        <div className="avatar-editor-preview">
          <Avatar
            value={photo ? value.avatar : formatAvatar(spec)}
            name={value.name}
            fallbackKey={fallbackKey}
            className="avatar-xl"
          />
          <Button
            size="sm"
            variant="ghost"
            icon={<Shuffle size={14} aria-hidden="true" />}
            disabled={off}
            onClick={() => choose(randomAvatar(spec))}
          >
            {t('account.profile.shuffle')}
          </Button>
        </div>
        <div className="avatar-editor-options">
          <fieldset className="avatar-choices" disabled={off}>
            <legend className="ui-label">{t('account.profile.style')}</legend>
            <div className="avatar-styles">
              {AVATAR_PATTERNS.map((pattern) => (
                <label key={pattern} className="avatar-choice" title={names.patterns[pattern]}>
                  <input
                    type="radio"
                    name={`${id}-style`}
                    className="avatar-input"
                    checked={!photo && spec.pattern === pattern}
                    onChange={() => choose({ ...spec, pattern })}
                  />
                  <GeneratedArt spec={{ ...spec, pattern }} name={value.name} />
                  <span className="sr-only">{names.patterns[pattern]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="avatar-choices" disabled={off}>
            <legend className="ui-label">{t('account.profile.background')}</legend>
            <div className="avatar-swatches">
              {AVATAR_BACKGROUNDS.map(([from, to], background) => (
                <label
                  key={from}
                  className="avatar-swatch"
                  title={names.backgrounds[background]}
                  style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
                >
                  <input
                    type="radio"
                    name={`${id}-background`}
                    className="avatar-input"
                    checked={!photo && spec.background === background}
                    onChange={() => choose({ ...spec, background })}
                  />
                  <span className="sr-only">{names.backgrounds[background]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="profile-photo-actions">
            <input
              ref={input}
              hidden
              aria-label={t('account.profile.photo')}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={off}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setLoading(true);
                onBusy?.(true);
                setError(false);
                try {
                  onChange({ ...value, avatar: await profilePhoto(file) });
                } catch {
                  setError(true);
                } finally {
                  setLoading(false);
                  onBusy?.(false);
                  if (input.current) input.current.value = '';
                }
              }}
            />
            <Button
              size="sm"
              icon={<Camera size={14} aria-hidden="true" />}
              disabled={off}
              aria-describedby={`${id}-photo-hint`}
              onClick={() => input.current?.click()}
            >
              {t(photo ? 'account.profile.changePhoto' : 'account.profile.choosePhoto')}
            </Button>
            {photo && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 size={14} aria-hidden="true" />}
                disabled={off}
                onClick={() => choose(spec)}
              >
                {t('account.profile.removePhoto')}
              </Button>
            )}
          </div>
          <span id={`${id}-photo-hint`} className="ui-hint">
            {t('account.profile.photoHint')}
          </span>
        </div>
      </div>
      <label className="ui-field">
        <span className="ui-label">{t('account.profile.name')}</span>
        <input
          className="ui-input"
          autoComplete="name"
          required
          maxLength={80}
          value={value.name}
          disabled={off}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </label>
      {loading && (
        <span role="status" className="ui-hint">
          {t('account.profile.processing')}
        </span>
      )}
      {error && (
        <span role="alert" className="ui-error">
          {t('account.errors.invalid_avatar')}
        </span>
      )}
    </>
  );
}
