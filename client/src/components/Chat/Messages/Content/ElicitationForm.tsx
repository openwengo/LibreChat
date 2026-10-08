import { useState, useCallback } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { Button, Input, Label, Checkbox, FieldMessage, fieldControl } from '@librechat/client';
import type { ElicitationPropertySchema, ElicitationRequest } from 'librechat-data-provider';
import type { RegisterOptions } from 'react-hook-form';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type ElicitationValues = Record<string, unknown>;

interface ElicitationFormProps {
  request: ElicitationRequest;
  serverName: string;
  onAccept: (data: ElicitationValues) => Promise<void>;
  onDecline: () => Promise<void>;
  onCancel: () => Promise<void>;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INPUT_TYPES: Partial<Record<NonNullable<ElicitationPropertySchema['format']>, string>> = {
  email: 'email',
  date: 'date',
  'date-time': 'datetime-local',
};

function isCheckbox(property: ElicitationPropertySchema): boolean {
  return property.type === 'boolean' && !property.enum;
}

/** A checkbox always answers, so an untouched one reports `false` rather than nothing. */
function getDefaultValues(request: ElicitationRequest): ElicitationValues {
  return Object.fromEntries(
    Object.entries(request.requestedSchema.properties).flatMap(([key, property]) => {
      if (isCheckbox(property)) {
        return [[key, property.default === true]];
      }
      return property.default === undefined ? [] : [[key, property.default]];
    }),
  );
}

export default function ElicitationForm({
  request,
  serverName,
  onAccept,
  onDecline,
  onCancel,
}: ElicitationFormProps) {
  const localize = useLocalize();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ElicitationValues>({ defaultValues: getDefaultValues(request) });
  const required = request.requestedSchema.required ?? [];

  const submit = useCallback(async (respond: () => Promise<void>) => {
    setIsSubmitting(true);
    setSubmitError(false);
    try {
      await respond();
    } catch {
      setSubmitError(true);
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const getRules = (
    key: string,
    property: ElicitationPropertySchema,
  ): RegisterOptions<ElicitationValues> => {
    const rules: RegisterOptions<ElicitationValues> = {
      required: required.includes(key) ? localize('com_ui_field_required') : false,
    };
    if (property.type === 'string') {
      if (property.minLength) {
        rules.minLength = {
          value: property.minLength,
          message: localize('com_ui_elicitation_min_length', { 0: property.minLength }),
        };
      }
      if (property.maxLength) {
        rules.maxLength = {
          value: property.maxLength,
          message: localize('com_ui_elicitation_max_length', { 0: property.maxLength }),
        };
      }
      if (property.format === 'email') {
        rules.pattern = { value: EMAIL_PATTERN, message: localize('com_auth_email_pattern') };
      }
    }
    if (property.type === 'number' || property.type === 'integer') {
      rules.valueAsNumber = true;
      if (property.minimum !== undefined) {
        rules.min = {
          value: property.minimum,
          message: localize('com_ui_elicitation_min_value', { 0: property.minimum }),
        };
      }
      if (property.maximum !== undefined) {
        rules.max = {
          value: property.maximum,
          message: localize('com_ui_elicitation_max_value', { 0: property.maximum }),
        };
      }
    }
    return rules;
  };

  const renderControl = (key: string, property: ElicitationPropertySchema, describedBy: string) => {
    const fieldId = `elicitation-${key}`;
    const invalid = errors[key] != null;
    if (isCheckbox(property)) {
      return (
        <Controller
          name={key}
          control={control}
          render={({ field }) => (
            <Checkbox
              id={fieldId}
              ref={field.ref}
              aria-labelledby={`${fieldId}-label`}
              aria-describedby={describedBy}
              checked={field.value === true}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
            />
          )}
        />
      );
    }
    const field = register(key, getRules(key, property));
    if (property.enum) {
      return (
        <select
          id={fieldId}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={fieldControl}
          {...field}
        >
          <option value="">{localize('com_ui_select')}</option>
          {property.enum.map((option, index) => (
            <option key={option} value={option}>
              {property.enumNames?.[index] || option}
            </option>
          ))}
        </select>
      );
    }
    const numeric = property.type === 'number' || property.type === 'integer';
    const step = property.type === 'integer' ? '1' : 'any';
    return (
      <Input
        id={fieldId}
        type={numeric ? 'number' : (property.format && INPUT_TYPES[property.format]) || 'text'}
        step={numeric ? step : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        {...field}
      />
    );
  };

  return (
    <section
      aria-label={localize('com_ui_input')}
      className="border-border-medium bg-surface-primary mx-auto max-w-2xl rounded-lg border p-6 shadow-xs"
    >
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-text-primary text-lg font-semibold">{localize('com_ui_input')}</h3>
        <span className="bg-surface-secondary text-text-secondary rounded-sm px-2 py-1 text-xs">
          {serverName}
        </span>
      </div>

      <p className="text-text-primary mb-6 whitespace-pre-line">{request.message}</p>

      <form onSubmit={handleSubmit((data) => submit(() => onAccept(data)))} noValidate>
        {Object.entries(request.requestedSchema.properties).map(([key, property]) => {
          const messageId = `elicitation-${key}-message`;
          const label = property.title || key;
          const checkbox = isCheckbox(property);
          return (
            <div key={key} className="mb-4">
              <div
                className={cn(checkbox && 'flex flex-row-reverse items-center justify-end gap-2')}
              >
                <Label
                  id={`elicitation-${key}-label`}
                  htmlFor={`elicitation-${key}`}
                  className={cn(!checkbox && 'mb-2 block')}
                >
                  {label}
                  {required.includes(key) && (
                    <span aria-hidden="true" className="text-text-warning ml-1">
                      *
                    </span>
                  )}
                </Label>
                {renderControl(key, property, messageId)}
              </div>
              <FieldMessage
                id={messageId}
                className="mt-1 whitespace-pre-line"
                message={errors[key]?.message as string | undefined}
                hint={property.description}
              />
            </div>
          );
        })}

        {submitError && (
          <p role="alert" className="text-text-destructive text-sm">
            {localize('com_ui_approval_error')}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => submit(onCancel)}
            disabled={isSubmitting}
          >
            {localize('com_ui_cancel')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => submit(onDecline)}
            disabled={isSubmitting}
          >
            {localize('com_ui_elicitation_decline')}
          </Button>
          <Button type="submit" variant="default" disabled={isSubmitting}>
            {localize('com_ui_submit')}
          </Button>
        </div>
      </form>
    </section>
  );
}
