/** A short MIDI message. The time is in seconds. */
export type MidiEvent = [time: number, status: number, data1: number, data2: number];
