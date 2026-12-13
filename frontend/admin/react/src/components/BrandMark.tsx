interface BrandMarkProps {
  size?: number;
  variant?: 'symbol' | 'horizontal' | 'horizontal-login';
  dark?: boolean;
}

export default function BrandMark({ size = 36, variant = 'symbol', dark }: BrandMarkProps) {
  const horizontal = variant !== 'symbol';
  return <img src={`/assets/brand/${variant}${dark && variant !== 'horizontal-login' ? '-dark' : ''}.svg`}
    width={horizontal ? size * 4 : size} height={size} alt={horizontal ? 'OntoPanda' : ''}
    style={{ display: 'block', maxWidth: '100%', objectFit: 'contain' }} />;
}
