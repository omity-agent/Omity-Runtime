import { Checkbox, RadioGroup } from "@ark-ui/react";
import { Check } from "lucide-react";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";
import { stack } from "styled-system/patterns";

import { choiceOption } from "./choiceOption";
import type { AskUserQuestion } from "./state";
const checkboxClasses = choiceOption({ kind: "checkbox" }),
  radioClasses = choiceOption({ kind: "radio" }),
  optionList = stack({ gap: "2" }),
  optionLabel = css({ color: "fg.muted", fontSize: "metadata" }),
  radioRoot = stack({ gap: "2" });
type ChoiceQuestion = Extract<AskUserQuestion, { kind: "choice" }>;
export function ChoiceOptions({
  question,
  selectedOptions,
  onOptionsChange,
}: {
  question: ChoiceQuestion;
  selectedOptions: string[];
  onOptionsChange: (options: string[]) => void;
}) {
  const { t } = useTranslation("conversation"),
    handleRadioChange = useCallback(
      ({ value }: { value: string | null }) => onOptionsChange(value ? [value] : []),
      [onOptionsChange],
    );
  if (question.multiple) {
    return (
      <Checkbox.Group
        className={optionList}
        value={selectedOptions}
        onValueChange={onOptionsChange}
      >
        {question.options.map((option) => (
          <Checkbox.Root className={checkboxClasses.root} key={option} value={option}>
            <Checkbox.HiddenInput />
            <Checkbox.Control className={checkboxClasses.control}>
              <Checkbox.Indicator className={checkboxClasses.indicator}>
                <Check size={14} />
              </Checkbox.Indicator>
            </Checkbox.Control>
            <Checkbox.Label className={checkboxClasses.label}>{option}</Checkbox.Label>
          </Checkbox.Root>
        ))}
      </Checkbox.Group>
    );
  }
  return (
    <RadioGroup.Root
      className={radioRoot}
      onValueChange={handleRadioChange}
      value={selectedOptions[0] ?? ""}
    >
      <RadioGroup.Label className={optionLabel}>{t("selectOne")}</RadioGroup.Label>
      <div className={optionList}>
        {question.options.map((option) => (
          <RadioGroup.Item className={radioClasses.root} key={option} value={option}>
            <RadioGroup.ItemHiddenInput />
            <RadioGroup.ItemControl className={radioClasses.control} />
            <RadioGroup.ItemText className={radioClasses.label}>{option}</RadioGroup.ItemText>
          </RadioGroup.Item>
        ))}
      </div>
    </RadioGroup.Root>
  );
}
