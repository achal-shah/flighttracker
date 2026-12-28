import { useEffect, useState } from 'react';
import {
  getCachedFlagSrc,
  loadFlagSrc,
  lookupCountryByModeSCode,
  markFlagLoadFailed,
} from '../registration';

interface RegistrationFlagProps {
  modeSCode: string;
}

export function RegistrationFlag({ modeSCode }: RegistrationFlagProps) {
  const match = lookupCountryByModeSCode(modeSCode);
  const code = match?.code.toLowerCase() ?? null;

  const [src, setSrc] = useState<string | null>(() =>
    code ? (getCachedFlagSrc(code) ?? null) : null,
  );

  useEffect(() => {
    if (!code) {
      setSrc(null);
      return;
    }

    const cached = getCachedFlagSrc(code);
    if (cached !== undefined) {
      setSrc(cached);
      return;
    }

    let cancelled = false;
    setSrc(null);
    void loadFlagSrc(code).then((resolved) => {
      if (!cancelled) {
        setSrc(resolved);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [code]);

  if (!match || !code || !src) {
    return null;
  }

  return (
    <img
      src={src}
      alt={match.country}
      title={match.country}
      className="ft-flag-icon"
      width={16}
      height={12}
      decoding="async"
      onError={() => {
        markFlagLoadFailed(code);
        setSrc(null);
      }}
    />
  );
}
