import { Check, LoaderCircle } from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";
import { visuallyHidden } from "styled-system/patterns";

import { reportPromiseErrors } from "../../../../services/errors";
import { useProfileChange } from "../../../../services/sessionMutations";
import { Field, IconButton, Select } from "../../../ui";
const action = css({
    alignItems: "center",
    display: "flex",
    gap: "1",
    maxWidth: "full",
    minWidth: "0",
  }),
  field = css({
    alignItems: "center",
    display: "flex",
    flexDirection: "row",
    flexGrow: 1,
    gap: "1",
    maxWidth: "full",
    minWidth: "0",
  }),
  select = css({
    background: "bg.emphasized",
    borderColor: "transparent",
    borderRadius: "md",
    flexGrow: 1,
    minWidth: "0",
    width: "full",
  }),
  busyIcon = css({ animationStyle: "busy" }),
  hiddenLabel = visuallyHidden();
export function ProfileAction({
  availableProfiles,
  currentProfile,
  disabled,
  sessionId,
}: {
  availableProfiles: string[];
  currentProfile?: string;
  disabled: boolean;
  sessionId: string;
}) {
  const { t } = useTranslation(["preparation", "conversation"]),
    { pending, change: onChange } = useProfileChange(sessionId),
    [selectedProfile, setSelectedProfile] = useState(currentProfile),
    changed = selectedProfile !== currentProfile,
    change = useCallback(
      (event: ChangeEvent<HTMLSelectElement>) => {
        setSelectedProfile(event.target.value || undefined);
      },
      [setSelectedProfile],
    ),
    confirm = useCallback(() => {
      reportPromiseErrors(onChange(selectedProfile));
    }, [onChange, selectedProfile]);
  useEffect(() => {
    setSelectedProfile(currentProfile);
  }, [currentProfile, setSelectedProfile]);
  return (
    <div className={action}>
      <Field.Root className={field} disabled={disabled || pending}>
        <Field.Label className={hiddenLabel}>{t("profile")}</Field.Label>
        <Select
          className={select}
          name="session-profile"
          onChange={change}
          value={selectedProfile ?? ""}
        >
          <option value="">{t("defaultProfile")}</option>
          {availableProfiles.map((profile) => (
            <option key={profile} value={profile}>
              {profile}
            </option>
          ))}
        </Select>
      </Field.Root>
      <IconButton
        aria-busy={pending}
        aria-label={t("conversation:confirmProfile")}
        disabled={disabled || pending || !changed}
        onClick={confirm}
        title={t("conversation:confirmProfile")}
        type="button"
        visual="ghost"
      >
        {pending ? (
          <LoaderCircle aria-hidden className={busyIcon} size={16} />
        ) : (
          <Check aria-hidden size={16} />
        )}
      </IconButton>
    </div>
  );
}
