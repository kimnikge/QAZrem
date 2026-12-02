import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface Props {
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
}

/** Code128-штрихкод (SVG). */
export function Barcode({ value, height = 44, width = 1.4, displayValue = true }: Props) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      JsBarcode(ref.current, value, {
        format: 'CODE128',
        width,
        height,
        displayValue,
        fontSize: 12,
        margin: 4,
        background: '#ffffff',
        lineColor: '#000000',
      });
    } catch {
      // Некорректный для Code128 код — оставляем пустое место
    }
  }, [value, height, width, displayValue]);

  return <svg ref={ref} style={{ maxWidth: '100%' }} />;
}
