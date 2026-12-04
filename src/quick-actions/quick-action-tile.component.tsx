import React, { type JSXElementConstructor } from 'react';
import { ConfigurableLink } from '@openmrs/esm-framework';
import styles from './quick-actions.scss';

export interface QuickActionTileProps {
  label: string;
  /** A styleguide icon, or a Carbon one where the styleguide has no such glyph. */
  Icon: JSXElementConstructor<{ size: number }>;
  subtitle?: string;
  /** A last line set apart from the subtitle, seen but not read out: the page says it once for every tile. */
  footer?: string;
  /** Where a link tile leads; without it, the tile is a button. */
  to?: string;
  onClick?: () => void;
  expanded?: boolean;
}

/** One quick action, as every home draws it: an icon over its label and subtitle, as a link or a button. */
export function QuickActionTile({ label, Icon, subtitle, footer, to, onClick, expanded }: QuickActionTileProps) {
  const content = (
    <>
      <span className={styles.icon}>
        <Icon size={20} />
      </span>
      <span className={styles.label}>{label}</span>
      {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      {footer && (
        <span className={styles.footer} aria-hidden="true">
          {footer}
        </span>
      )}
    </>
  );
  if (to) {
    return (
      <ConfigurableLink to={to} className={styles.tile}>
        {content}
      </ConfigurableLink>
    );
  }
  return (
    <button type="button" className={styles.tile} onClick={onClick} aria-expanded={expanded}>
      {content}
    </button>
  );
}
