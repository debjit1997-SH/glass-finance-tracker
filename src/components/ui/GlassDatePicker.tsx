import React, { useId } from 'react';

interface GlassDatePickerProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const GlassDatePicker: React.FC<GlassDatePickerProps> = ({
  label,
  error,
  helperText,
  className = '',
  id,
  required,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const message = error || helperText;
  const messageId = `${inputId}-message`;
  const description = [describedBy, message ? messageId : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-[color:var(--muted)]">
          {label} {required && <span className="text-rose-400" aria-hidden="true">*</span>}
        </label>
      )}

      <input
        {...props}
        id={inputId}
        type="date"
        required={required}
        aria-invalid={error ? true : invalid}
        aria-describedby={description || undefined}
        className={`glass-input min-w-0 w-full text-sm ${className}`}
      />

      {message && (
        <span id={messageId} className={`text-xs ${error ? 'text-rose-400' : 'text-[color:var(--muted)]'}`}>
          {message}
        </span>
      )}
    </div>
  );
};
