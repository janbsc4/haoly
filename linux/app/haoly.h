// The C interface of libhaoly.so: Haoly's shared Swift core (mac/Sources/HaolyCore) behind
// linux/Sources/HaolyBridge. Values travel as JSON. Call everything from the main thread.
#pragma once
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    // Something changed that no command of ours asked for, such as the state of the sync.
    void (*changed)(void);
    // Answers haoly_request, on the main thread.
    void (*reply)(int id, const char *json);
    void (*sha256)(const uint8_t *bytes, size_t count, uint8_t digest[32]);
    // These two are called on other threads. The first returns malloc'ed text or NULL.
    char *(*read_secret)(void);
    // NULL forgets the secret. Returns 0 when it could not be saved.
    int (*write_secret)(const char *secret);
} haoly_host;

// Loads the cards from `resources` and what was studied from `data`. Returns a file descriptor
// that becomes readable when Swift has work for the main thread, or -1 if the cards are missing.
int haoly_start(const char *resources, const char *data, const char *locale, const haoly_host *host);
// Does that work.
void haoly_run_pending(void);
// Runs a command and returns the answer. Free it with free().
char *haoly_call(const char *command, const char *json);
// Starts something slow, which ends in host->reply with the same id.
void haoly_request(int id, const char *command, const char *json);

#ifdef __cplusplus
}
#endif
