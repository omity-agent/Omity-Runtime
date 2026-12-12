import { Brain, Cpu, Layers, type LucideIcon, TextAlignStart } from "lucide-react";
import { type ChangeEvent, useCallback, useId } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { Field, Input, Select } from "../ui";
import type { useSessionPreferences } from "./options/preferences";
import { fieldLabel, setupControl } from "./setupLayout";
const columns = css({
    alignItems: "start",
    display: "grid",
    gap: "3",
    gridTemplateColumns: {
      base: "repeat(auto-fit, minmax(clamp(40%, {sizes.setupColumn}, 100%), 1fr))",
      md: "minmax(0, 1fr) minmax(0, 1.4fr) minmax({sizes.setupColumn}, 1fr) minmax(0, 0.8fr)",
    },
  }),
  profileControl = css(setupControl),
  modelControl = css(setupControl, {
    _invalid: { borderColor: "status.error" },
    fontFamily: "mono",
    textOverflow: "ellipsis",
  }),
  error = css({ color: "status.error", fontSize: "metadata" }),
  inputs = [
    { icon: Cpu, name: "model" },
    { icon: Brain, name: "reasoningEffort" },
    { icon: TextAlignStart, name: "verbosity" },
  ] as const;
export function ModelFields({
  availableProfiles,
  disabled,
  onProfileChange,
  profile,
  selection,
}: {
  availableProfiles: string[];
  disabled: boolean;
  onProfileChange: (profile?: string) => void;
  profile?: string;
  selection: ReturnType<typeof useSessionPreferences>;
}) {
  const { t } = useTranslation("preparation"),
    changeProfile = useCallback(
      (event: ChangeEvent<HTMLSelectElement>) => {
        onProfileChange(event.currentTarget.value || undefined);
      },
      [onProfileChange],
    );
  return (
    <div className={columns}>
      <Field.Root disabled={disabled}>
        <Field.Label className={fieldLabel}>
          <Layers aria-hidden />
          {t("profile")}
        </Field.Label>
        <Select
          className={profileControl}
          name="profile"
          onChange={changeProfile}
          value={profile ?? ""}
        >
          <option value="">{t("defaultProfile")}</option>
          {availableProfiles.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </Field.Root>
      {inputs.map(({ icon, name }) => (
        <ModelInput
          disabled={disabled || !selection.ready}
          icon={icon}
          key={name}
          name={name}
          {...selection[name]}
        />
      ))}
    </div>
  );
}
function ModelInput({
  disabled,
  icon: Icon,
  name,
  onChange,
  value,
}: {
  disabled: boolean;
  icon: LucideIcon;
  name: (typeof inputs)[number]["name"];
  onChange: (value: string) => void;
  value: string;
}) {
  const { t } = useTranslation("preparation"),
    errorId = useId(),
    required = name === "model",
    invalid = !disabled && required && value.trim().length === 0,
    change = useCallback(
      (event: ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.value),
      [onChange],
    );
  return (
    <Field.Root disabled={disabled} invalid={invalid}>
      <Field.Label className={fieldLabel}>
        <Icon aria-hidden />
        {t(name)}
      </Field.Label>
      <Input
        aria-describedby={invalid ? errorId : undefined}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className={modelControl}
        name={name}
        onChange={change}
        required={required}
        spellCheck={false}
        value={value}
      />
      {invalid && (
        <span className={error} id={errorId}>
          {t("modelRequired")}
        </span>
      )}
    </Field.Root>
  );
}
