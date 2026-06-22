/**
 * Spinner.tsx
 *
 * Loading spinner indicator.
 */

interface SpinnerProps {
  size?: number;
  color?: string;
}

export function Spinner({ size = 24, color = "var(--color-foreground)" }: SpinnerProps) {
  return (
    <div
      style={{
        width: size,
        height: size,
        border: `2px solid rgba(2, 2, 2, 0.15)`,
        borderTopColor: color,
        borderRadius: "50%",
        animation: "spin 0.8s linear infinite",
      }}
    />
  );
}
