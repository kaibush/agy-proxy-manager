package common

import "strings"

// NormalizeFlags preserves positional arguments while allowing flags after them.
func NormalizeFlags(args []string, boolean map[string]bool) []string {
	options := []string{}
	positional := []string{}
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			positional = append(positional, args[i+1:]...)
			break
		}
		if strings.HasPrefix(arg, "-") && arg != "-" {
			options = append(options, arg)
			name := strings.TrimLeft(strings.SplitN(arg, "=", 2)[0], "-")
			if !strings.Contains(arg, "=") && !boolean[name] && i+1 < len(args) {
				i++
				options = append(options, args[i])
			}
		} else {
			positional = append(positional, arg)
		}
	}
	return append(options, positional...)
}
