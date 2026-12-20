interface StatsCardProps {
  value: number | string;
  label: string;
}

export default function StatsCard({ value, label }: StatsCardProps) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
