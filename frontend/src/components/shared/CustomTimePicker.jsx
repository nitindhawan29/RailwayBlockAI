import React from 'react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

export const CustomTimePicker = ({ value, onChange, disabled, id }) => {
  const [hour, min] = value ? value.split(':') : ['', ''];

  const handleHourChange = (v) => {
    onChange(`${v}:${min || '00'}`);
  };

  const handleMinChange = (v) => {
    onChange(`${hour || '00'}:${v}`);
  };

  return (
    <div className="flex items-center gap-2 w-full" id={id}>
      <Select value={hour} onValueChange={handleHourChange} disabled={disabled}>
        <SelectTrigger className="font-mono flex-1">
          <SelectValue placeholder="HH" />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 24 }).map((_, i) => {
            const h = String(i).padStart(2, '0');
            return <SelectItem key={h} value={h}>{h}</SelectItem>;
          })}
        </SelectContent>
      </Select>
      <span className="text-on-surface-variant font-bold">:</span>
      <Select value={min} onValueChange={handleMinChange} disabled={disabled}>
        <SelectTrigger className="font-mono flex-1">
          <SelectValue placeholder="MM" />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 60 }).map((_, i) => {
            const m = String(i).padStart(2, '0');
            return <SelectItem key={m} value={m}>{m}</SelectItem>;
          })}
        </SelectContent>
      </Select>
    </div>
  );
};
