/* global bindTabFaviconImg */
import { useId } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Section = ({ children, description, title }) => (
  <Card>
    <CardHeader>
      <CardTitle>
        <h2 className="text-lg">{title}</h2>
      </CardTitle>
      {description ? <CardDescription>{description}</CardDescription> : null}
    </CardHeader>
    <CardContent className="flex flex-col gap-4">{children}</CardContent>
  </Card>
);

export const Actions = ({ children }) => (
  <div className="flex flex-wrap items-center gap-2">{children}</div>
);

export const Notice = ({ children }) =>
  children ? (
    <Alert role="status">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  ) : null;

export const Empty = ({ children }) => (
  <p className="text-muted-foreground py-6 text-center text-sm">{children}</p>
);

export const TextField = ({ help, label, onValueChange, ...props }) => {
  const id = useId();

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        onChange={(event) => onValueChange(event.target.value)}
        {...props}
      />
      {help ? <FieldDescription>{help}</FieldDescription> : null}
    </Field>
  );
};

export const CheckboxField = ({ checked, help, label, onCheckedChange }) => {
  const id = useId();

  return (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
      />
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {help ? <FieldDescription>{help}</FieldDescription> : null}
      </FieldContent>
    </Field>
  );
};

// Radix Select reserves the empty string, which the filters use for "all".
const EMPTY_VALUE = "__empty__";

export const SelectField = ({ help, label, onValueChange, options, value }) => {
  const id = useId();

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value || EMPTY_VALUE}
        onValueChange={(next) =>
          onValueChange(next === EMPTY_VALUE ? "" : next)
        }
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([option, text]) => (
            <SelectItem key={option} value={option || EMPTY_VALUE}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {help ? <FieldDescription>{help}</FieldDescription> : null}
    </Field>
  );
};

export const Favicon = ({ pageUrl, url }) => (
  <img
    key={`${url}|${pageUrl}`}
    ref={(img) => {
      if (img) {
        bindTabFaviconImg(img, url, pageUrl);
      }
    }}
    alt=""
    className="size-4 shrink-0"
  />
);
