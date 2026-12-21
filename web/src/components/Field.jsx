import { Inp, Sel, Txt } from './Inputs.jsx';

// A labelled input. Pass `as="select"` with children for a drop-down, `as="textarea"` for a text area.
export default function Field({ as, children, ...props }) {
  if (as === 'select') return <Sel {...props}>{children}</Sel>;
  if (as === 'textarea') return <Txt {...props} />;
  return <Inp {...props} />;
}
