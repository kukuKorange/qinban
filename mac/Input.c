#include "Input.h"
#include <CoreMIDI/CoreMIDI.h>
#include <dispatch/dispatch.h>
#include <string.h>
static MIDIClientRef client;
static MIDIPortRef port;
static MIDIEndpointRef source;
static Listener receive;
static void visit(void *ctx, MIDITimeStamp time, MIDIUniversalMessage message) {
  if (message.type != kMIDIMessageTypeChannelVoice1)
    return;
  const typeof(message.channelVoice1) cv = message.channelVoice1;
  int type = cv.status;
  int n = type == 11 ? cv.controlChange.index : cv.note.number;
  int v = type == 11 ? cv.controlChange.data : cv.note.velocity;
  if (type == 8 || type == 9 || type == 11)
    dispatch_async(dispatch_get_main_queue(), ^{
      receive(type, n, v);
    });
}
void stopPiano(void) {
  if (source)
    MIDIPortDisconnectSource(port, source);
  source = 0;
}
int listenPiano(Listener callback) {
  receive = callback;
  if (!client && MIDIClientCreate(CFSTR("Keys"), NULL, NULL, &client))
    return -1;
  if (!port && MIDIInputPortCreateWithProtocol(
                   client, CFSTR("In"), kMIDIProtocol_1_0, &port,
                   ^(const MIDIEventList *l, void *ctx) {
                     MIDIEventListForEachEvent(l, visit, NULL);
                   }))
    return -1;
  MIDIEndpointRef next = 0;
  for (int i = 0; i < MIDIGetNumberOfSources(); i++) {
    MIDIEndpointRef e = MIDIGetSource(i);
    CFStringRef name = NULL;
    SInt32 off = 0;
    MIDIObjectGetIntegerProperty(e, kMIDIPropertyOffline, &off);
    MIDIObjectGetStringProperty(e, kMIDIPropertyDisplayName, &name);
    if (name) {
      if (!off &&
          CFStringFind(name, CFSTR("GENERAL Piano"), kCFCompareCaseInsensitive)
                  .location != kCFNotFound)
        next = e;
      CFRelease(name);
    }
    if (next)
      break;
  }
  if (next != source) {
    stopPiano();
    if (next && MIDIPortConnectSource(port, next, NULL))
      return -1;
    source = next;
  }
  return source ? 1 : 0;
}
