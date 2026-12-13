"use client";

import { Select } from "radix-ui";
import { Check, ChevronDown, ChevronUp } from "lucide-react";

type Option = { value: string; label: string };

export default function AppSelect({ id, value, onChange, options, disabled, required, className = "" }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  disabled?: boolean;
  required?: boolean;
  className?: string;
}) {
  // Radix reserves an empty value for placeholders. Option IDs also let the
  // explicit "no selection" item behave like every other selectable item.
  const selectedIndex = options.findIndex(option => option.value === value);
  return <Select.Root value={selectedIndex < 0 ? "" : `option-${selectedIndex}`} onValueChange={key => {
    const option = options[Number(key.slice(7))];
    if (option) onChange(option.value);
  }} disabled={disabled}>
    <Select.Trigger id={id} className={`app-select ${className}`} aria-required={required || undefined}>
      <Select.Value>{options[selectedIndex]?.label}</Select.Value>
      <Select.Icon className="app-select-chevron"><ChevronDown size={16} strokeWidth={1.8}/></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Content className="app-select-popup" data-app-select-popup="" position="popper" sideOffset={6} collisionPadding={12} align="start" onEscapeKeyDown={event => event.stopPropagation()}>
        <Select.ScrollUpButton className="app-select-scroll"><ChevronUp size={16}/></Select.ScrollUpButton>
        <Select.Viewport className="app-select-options">
          {options.map((option, index) => <Select.Item key={option.value} value={`option-${index}`} className="app-select-option" textValue={option.label}>
            <Select.ItemText>{option.label}</Select.ItemText>
            <Select.ItemIndicator className="app-select-check"><Check size={16} strokeWidth={2}/></Select.ItemIndicator>
          </Select.Item>)}
        </Select.Viewport>
        <Select.ScrollDownButton className="app-select-scroll"><ChevronDown size={16}/></Select.ScrollDownButton>
      </Select.Content>
    </Select.Portal>
  </Select.Root>;
}
