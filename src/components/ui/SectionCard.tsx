import { useId, type ReactNode } from "react";
import { SilkIcon, type SilkIconName } from "../SilkIcon";

interface SectionCardProps {
  title: ReactNode;
  icon?: SilkIconName;
  right?: ReactNode;
  asFieldset?: boolean;
  disabled?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

/**
 * Opaque bordered section card that replaces legacy <fieldset><legend>
 * border-straddling headings across both modern and retro themes.
 */
export function SectionCard({
  title,
  icon,
  right,
  asFieldset = false,
  disabled = false,
  className = "",
  bodyClassName = "",
  children,
}: SectionCardProps) {
  const headingId = useId();
  const content = (
    <>
      <div className="ui-section-header">
        <span id={headingId} className="flex items-center gap-1.5 min-w-0 truncate">
          {icon && <SilkIcon name={icon} size={14} />}
          <span className="truncate">{title}</span>
        </span>
        {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
      </div>
      <div className={`ui-section-body ${bodyClassName}`}>{children}</div>
    </>
  );

  if (asFieldset) {
    return (
      <fieldset
        disabled={disabled}
        aria-labelledby={headingId}
        className={`ui-section-card ${className}`}
      >
        {content}
      </fieldset>
    );
  }

  return (
    <section aria-labelledby={headingId} className={`ui-section-card ${className}`}>
      {content}
    </section>
  );
}
