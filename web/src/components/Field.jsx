// A labelled input. Pass `as="select"` with children for a drop-down.
export default function Field({ label, as: Tag = 'input', children, ...props }) {
  return <label>{label}<Tag {...props}>{children}</Tag></label>;
}
