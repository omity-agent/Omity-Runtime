import { type SubmitEvent, useRef, useState } from "react";

import { reportPromiseErrors } from "../errors";
export function useFormSubmission(ready: boolean, send: () => Promise<void>) {
  const [submitting, setSubmitting] = useState(false),
    inFlight = useRef(false),
    submit = async () => {
      if (!ready || inFlight.current) {
        return;
      }
      inFlight.current = true;
      setSubmitting(true);
      try {
        await send();
      } finally {
        inFlight.current = false;
        setSubmitting(false);
      }
    },
    handleSubmit = () => reportPromiseErrors(submit()),
    handleFormSubmit = (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      handleSubmit();
    };
  return { handleFormSubmit, handleSubmit, submitDisabled: submitting || !ready, submitting };
}
