"use client";

import { Toaster as ChakraToaster, Portal, Stack, Toast } from "@chakra-ui/react";
import { FiAlertCircle, FiAlertTriangle, FiCheckCircle, FiClock, FiInfo, FiX } from "react-icons/fi";
import { toaster } from "./toast";

const indicators = new Map([
  ["success", FiCheckCircle],
  ["error", FiAlertCircle],
  ["warning", FiAlertTriangle],
  ["loading", FiClock],
]);

export const Toaster = () => (
  <Portal>
    <ChakraToaster toaster={toaster} insetInline={{ mdDown: "4" }}>
      {(toast) => {
        const Indicator = indicators.get(toast.type ?? "info") ?? FiInfo;
        const isAlert = toast.type === "error" || toast.type === "warning";

        return (
          <Toast.Root
            width="min(24rem, 100vw - 2rem)"
            bg="var(--surface)"
            color="var(--ink)"
            border="1px solid var(--line)"
            borderRadius="11px"
            boxShadow="0 4px 16px rgb(0 0 0 / 12%)"
            p="4"
            _motionReduce={{ transition: "none" }}
          >
            <Indicator
              aria-hidden="true"
              size={20}
              color={isAlert ? "var(--error)" : "var(--green)"}
              style={{ flexShrink: 0 }}
            />
            <Stack gap="1" flex="1" minWidth="0" overflowWrap="anywhere">
              {toast.title && (
                <Toast.Title fontSize="15px" fontWeight="550" marginEnd="0">
                  {toast.title}
                </Toast.Title>
              )}
              {toast.description && (
                <Toast.Description color="var(--muted)" opacity="1">
                  {toast.description}
                </Toast.Description>
              )}
              {toast.action && (
                <Toast.ActionTrigger
                  alignSelf="start"
                  mt="1"
                  bg="var(--button)"
                  color="var(--button-text)"
                  border="none"
                  borderRadius="7px"
                  _hover={{ bg: "var(--button-hover)" }}
                >
                  {toast.action.label}
                </Toast.ActionTrigger>
              )}
            </Stack>
            {toast.closable && (
              <Toast.CloseTrigger
                position="static"
                m="-1"
                color="var(--muted)"
                _hover={{ color: "var(--green)", bg: "var(--wash)" }}
              >
                <FiX />
              </Toast.CloseTrigger>
            )}
          </Toast.Root>
        );
      }}
    </ChakraToaster>
  </Portal>
);
