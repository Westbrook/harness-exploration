# Count lines, words, and characters from stdin and print JSON.
import json
import sys


def main() -> None:
    text = sys.stdin.read()
    lines = text.splitlines()
    words = text.split()
    print(
        json.dumps(
            {
                "lines": len(lines),
                "words": len(words),
                "chars": len(text),
            }
        )
    )


if __name__ == "__main__":
    main()
