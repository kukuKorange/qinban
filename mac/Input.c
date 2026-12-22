#include "Input.h"
#include <CoreMIDI/CoreMIDI.h>
#include <dispatch/dispatch.h>
#include <string.h>
static MIDIClientRef client;
static MIDIPortRef port;
static MIDIEndpointRef source;
static Listener receive;
static dispatch_queue_t delivery;
static void visit(void *ctx, MIDITimeStamp time, MIDIUniversalMessage message) {
  if (message.type != kMIDIMessageTypeChannelVoice1)
    return;
  const typeof(message.channelVoice1) cv = message.channelVoice1;
  int type = cv.status;
  int n = type == 11 ? cv.controlChange.index : cv.note.number;
  int v = type == 11 ? cv.controlChange.data : cv.note.velocity;
  if (type == 8 || type == 9 || type == 11)
    dispatch_async(delivery, ^{
      receive(type, n, v);
    });
}
void stopPiano(void) {
  if (source)
    MIDIPortDisconnectSource(port, source);
  source = 0;
}
int listenPiano(Listener callback) {
  // listenPiano runs on the main thread on every rescan. Set the callback
  // only once, before opening the MIDI port, and preserve packet order.
  if (!delivery) {
    delivery = dispatch_queue_create("local.qinban.input",
        dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0));
    receive = callback;
  }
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
