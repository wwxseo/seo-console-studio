export function WhatsAppCheck({ checked, onChange }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="visit-wa-check">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
        <path d="M3.5 8.2 6.7 11.5 12.7 4.6" pathLength="1" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      仅看 WhatsApp 点击
    </label>
  );
}
