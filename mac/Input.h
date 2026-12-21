#include <stdint.h>
typedef void (*Listener)(int, int, int);
int listenPiano(Listener callback);
void stopPiano(void);
