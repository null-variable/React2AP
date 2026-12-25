# Your own blocks

When the [blocks](blocks.md) of the engine cannot make a sound, write a block in C++. Put the files in the folder
`blocks/` of the project. The `react2ap` command compiles them, checks them and puts them into the plugin. Projects
without this folder need no compiler.

## Compiler

| System | What to install |
| --- | --- |
| macOS | Apple's command line tools: `xcode-select --install` |
| Windows | the Build Tools for Visual Studio with the workload "Desktop development with C++" |
| Linux | g++ 12 or clang++ 15, or newer |

On macOS and Linux, the environment variable `CXX` chooses another compiler. On Linux, the plugin may need a glibc as
new as the one it was built with, so build releases on the oldest system that you support.

## Write a block

A block is a class with a name, settings and a function that makes the sound. This is `blocks/boost.cpp`:

```cpp
#include <cmath>
#include "react2ap/block.h"

using namespace react2ap::own;

struct Boost : Block {
    static constexpr const char* name = "boost";
    static constexpr react2ap_setting settings[] = {
        number("amount", "dB", 0, 24, 6),
        toggle("invert", false),
    };

    void process(const react2ap_process_info& info) override {
        const Value amount(info, 0), invert(info, 1);
        const double sign = invert[0] > 0 ? -1 : 1;
        for (int c = 0; c < info.output_channels; ++c)
            for (int i = 0; i < info.frames; ++i)
                info.output[c][i] = static_cast<float>(info.input[c][i] * sign * std::pow(10, amount[i] / 20));
    }
};
REACT2AP_BLOCKS(Boost)
```

All `.cpp` files directly in `blocks/` become one library. Write `REACT2AP_BLOCKS` once in it, with all classes:
`REACT2AP_BLOCKS(Boost, Crush)`. A name starts with a lowercase letter, has at most 64 letters, digits and underscores,
and is not the name of a block of the engine.

## Use it

```ts
import { chain, gain, ownBlock } from '@react2ap/sdk/dsp';

const processor = chain(
  ownBlock('boost', { id: 'drive', settings: { amount: 'drive', invert: true } }),
  gain({ db: -6 }),
);
```

`ownBlock` also takes `bypass`, which the engine takes care of, and `sidechain` for blocks that have one. After
`react2ap check`, the editor knows the names of your blocks and their settings.

## Settings

| Function | Value in TypeScript |
| --- | --- |
| `number(name, unit, minimum, maximum, default)` | a number, a parameter or `modulate`; with the units `Hz`, `ms` and `s` also `beats` |
| `logNumber(...)` | the same on a logarithmic scale, for frequencies and times; the minimum is above 0 |
| `integer(name, unit, minimum, maximum, default)` | a whole number or a parameter |
| `toggle(name, default)` | `true`, `false` or a parameter |
| `choice(name, options, default)` | one of the options or a parameter; `options` is a static array, and the default is an index |

The units are `Hz`, `dB`, `ms`, `s`, `%`, `semitones`, `cents`, `ratio`, `samples` and `bpm`, or `nullptr` for none.

`Value amount(info, 0)` reads the first setting, and `amount[i]` is its value at sample `i`. Only `number` and
`logNumber` change within a call. A choice is the index of its option.

## Functions of a block

| Function | What it does |
| --- | --- |
| `prepare(info)` | Gets the sample rate, the largest number of frames and the channels. Allocate all memory here. The block stays silent when it returns `false`. |
| `reset(values)` | Forgets all sound, such as the contents of a delay. |
| `process(info)` | Makes the sound. Required. |
| `latency()` | How many samples the output is late. It stays the same until the next `prepare`. |
| `tail()` | How many samples the output goes on after the input fell silent, or `REACT2AP_ENDLESS_TAIL`. |

`reset`, `process` and `tail` run on the audio thread. They must not allocate memory, lock, read files, wait or throw.
An output may be the same memory as its input, so read a sample before you write it.

The class can also have these members:

| Member | Meaning |
| --- | --- |
| `static constexpr bool hasSidechain = true` | It has a second input, `info.sidechain`. |
| `static constexpr bool isStereo = true` | It always gives two channels. Otherwise it gives as many as it gets. |
| `static constexpr int32_t versions[] = {1, 2}` | The versions that it still has. |

Wrap a setting in `changesLatency(...)` when the latency depends on it. This works for `integer`, `toggle` and
`choice`. In TypeScript the setting then takes only a fixed value or a parameter with `automatable: false`.

## Change a released block

Projects of your users have to sound the same after an update. When a change alters the sound, add a version instead
of replacing the old one. The constructor gets the version that the plugin uses:

```cpp
static constexpr int32_t versions[] = {1, 2};
explicit Boost(int32_t version) : version(version) {}
```

`react2ap.lock.json` keeps a plugin at its version until you run `react2ap upgrade-blocks`.

## Errors

| Code | Meaning |
| --- | --- |
| `E_COMPILER` | No compiler was found. |
| `E_COMPILE` | The compiler found an error, shown with its file and line. |
| `E_BLOCK_LIBRARY` | The library does not fit, for example because of a wrong name or range. |
