# create-react2ap

Starts an audio plugin project with [React2AP](https://github.com/null-variable/React2AP).

```sh
npm create react2ap my-plugin
bun create react2ap my-plugin
```

It asks for what is missing. The options are `--template <effect|instrument|midi>`, `--name <text>` and `--vendor <text>`. npm needs `--` before them:

```sh
npm create react2ap my-synth -- --template instrument --vendor "My Company"
```
