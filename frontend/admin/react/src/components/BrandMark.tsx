interface BrandMarkProps {
  size?: number;
  horizontal?: boolean;
  dark?: boolean;
}

export default function BrandMark({ size = 36, horizontal, dark }: BrandMarkProps) {
  const variant = horizontal ? 'horizontal' : 'symbol';
  return <img src={`/assets/brand/${variant}${dark ? '-dark' : ''}.svg`}
    width={horizontal ? size * 4 : size} height={size} alt={horizontal ? 'OntoPanda' : ''}
    style={{ display: 'block', maxWidth: '100%', objectFit: 'contain' }} />;
}
