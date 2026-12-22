import { useEffect, useState } from "react";
import { FiArrowRight, FiSearch } from "react-icons/fi";
import { api } from "../api";
import { Box, Button, Flex, Image, Input, Text } from "@chakra-ui/react";
import { parseGitHubUsername } from "../utils/githubProfile";

interface ProfileResult {
  login: string;
  avatar_url?: string;
  html_url?: string;
}

interface ProfileSearchInputProps {
  onViewProfile: (username: string) => void;
}

// Open upward when the list would run past the screen and stretch the page.
function keepOnScreen(menu: HTMLDivElement | null) {
  if (menu && menu.getBoundingClientRect().bottom > window.innerHeight) {
    menu.style.top = "auto";
    menu.style.bottom = "calc(100% + 8px)";
  }
}

export default function ProfileSearchInput({
  onViewProfile,
}: ProfileSearchInputProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProfileResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    const parsed = parseGitHubUsername(trimmed);
    if (parsed && trimmed.includes("github.com")) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const response = await api.get("/search_profiles", {
          params: { query: trimmed, limit: 4 },
          signal: controller.signal,
        });
        const profiles = response.data?.profiles ?? [];
        setResults(profiles);
        setIsOpen(profiles.length > 0);
        setHighlightedIndex(profiles.length > 0 ? 0 : -1);
      } catch {
        if (controller.signal.aborted) return;
        setResults([]);
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, focused]);

  const submitSearch = (selectedUsername?: string) => {
    const parsed = selectedUsername || parseGitHubUsername(query);
    if (!parsed) {
      setInvalid(true);
      return;
    }
    onViewProfile(parsed);
    setQuery("");
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  return (
    <div className="profile-field">
      <div className="profile-search">
        <FiSearch aria-hidden />
        <Box position="relative" flex={1}>
          <Input
            variant="flushed"
            aria-label="GitHub username or profile URL"
            aria-invalid={invalid}
            aria-describedby={invalid ? "profile-error" : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setInvalid(false);
              setResults([]);
              setIsOpen(false);
              setHighlightedIndex(0);
            }}
            onFocus={() => {
              setFocused(true);
              setIsOpen(results.length > 0);
              setHighlightedIndex(results.length > 0 ? 0 : -1);
            }}
            onBlur={() => { setFocused(false); setIsOpen(false); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                if (!results.length) return;
                event.preventDefault();
                setIsOpen(true);
                setHighlightedIndex((current) => {
                  if (current < 0) return 0;
                  return (current + 1) % results.length;
                });
                return;
              }

              if (event.key === "ArrowUp") {
                if (!results.length) return;
                event.preventDefault();
                setIsOpen(true);
                setHighlightedIndex((current) => {
                  if (current < 0) return results.length - 1;
                  return (current - 1 + results.length) % results.length;
                });
                return;
              }

              if (event.key === "Enter") {
                event.preventDefault();
                submitSearch(isOpen ? results[highlightedIndex]?.login : undefined);
              }

              if (event.key === "Escape") {
                setIsOpen(false);
                setInvalid(false);
              }
            }}
            placeholder="GitHub username or URL"
          />
        </Box>
        <Button aria-label="View tree" onClick={() => submitSearch()}><FiArrowRight /></Button>
        {isOpen && !invalid && (
          <Box
            ref={keepOnScreen}
            position="absolute"
            top="calc(100% + 8px)"
            left="-1px"
            right="-1px"
            zIndex={10}
            bg="var(--paper)"
            border="1px solid"
            borderColor="rgba(112, 142, 136, 0.55)"
            borderRadius="10px"
            overflow="hidden"
          >
            {results.map((profile, index) => (
              <Flex
                key={profile.login}
                align="center"
                gap={2}
                px={3}
                py={2}
                cursor="pointer"
                bg={index === highlightedIndex ? "rgba(112, 142, 136, 0.24)" : "transparent"}
                _hover={{ bg: "rgba(112, 142, 136, 0.2)" }}
                onMouseEnter={() => setHighlightedIndex(index)}
                onPointerDown={(event) => {
                  event.preventDefault();
                  submitSearch(profile.login);
                }}
              >
                {profile.avatar_url && (
                  <Image
                    src={profile.avatar_url}
                    alt={profile.login}
                    boxSize="24px"
                    borderRadius="full"
                  />
                )}
                <Text fontSize="sm" color="var(--ink)" truncate>
                  @{profile.login}
                </Text>
              </Flex>
            ))}
          </Box>
        )}
        {invalid && (
          <small id="profile-error" role="alert">
            Enter a valid GitHub username or profile URL.
          </small>
        )}
      </div>
    </div>
  );
}
