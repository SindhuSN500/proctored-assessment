// Supported programming languages. Shared by the browser (dropdown, starter
// code, highlighting) and the API (validation), so the two can never disagree
// about which languages exist.
//
// - id:        stable value sent to and stored by the API
// - highlight: highlight.js language name used by the editor and reviewer view
// - indent:    string inserted by Tab and used for auto-indent
// The code is never executed; starter code only reads the input described in
// the problem statement and leaves the solution to the candidate.

const java = `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();
        int[] nums = new int[n];
        for (int i = 0; i < n; i++) nums[i] = sc.nextInt();
        int target = sc.nextInt();

        // TODO: print the two indices i and j (i < j), separated by a space
    }
}
`;

const python = `import sys


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    nums = list(map(int, data[1:1 + n]))
    target = int(data[1 + n])

    # TODO: print the two indices i and j (i < j), separated by a space


if __name__ == "__main__":
    main()
`;

const c = `#include <stdio.h>

int main(void) {
    int n;
    scanf("%d", &n);
    int nums[100000];
    for (int i = 0; i < n; i++) scanf("%d", &nums[i]);
    int target;
    scanf("%d", &target);

    /* TODO: print the two indices i and j (i < j), separated by a space */

    return 0;
}
`;

const cpp = `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> nums(n);
    for (auto &x : nums) cin >> x;
    int target;
    cin >> target;

    // TODO: print the two indices i and j (i < j), separated by a space

    return 0;
}
`;

const javascript = `const data = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);
const n = data[0];
const nums = data.slice(1, 1 + n);
const target = data[1 + n];

// TODO: print the two indices i and j (i < j), separated by a space
`;

const csharp = `using System;
using System.Linq;

public class Program
{
    public static void Main()
    {
        var tokens = Console.In.ReadToEnd()
            .Split((char[])null, StringSplitOptions.RemoveEmptyEntries)
            .Select(int.Parse)
            .ToArray();
        int n = tokens[0];
        int[] nums = tokens.Skip(1).Take(n).ToArray();
        int target = tokens[1 + n];

        // TODO: print the two indices i and j (i < j), separated by a space
    }
}
`;

export const LANGUAGES = Object.freeze([
  { id: 'java', label: 'Java', highlight: 'java', indent: '    ', starterCode: java },
  { id: 'python', label: 'Python', highlight: 'python', indent: '    ', starterCode: python },
  { id: 'c', label: 'C', highlight: 'c', indent: '    ', starterCode: c },
  { id: 'cpp', label: 'C++', highlight: 'cpp', indent: '    ', starterCode: cpp },
  { id: 'javascript', label: 'JavaScript', highlight: 'javascript', indent: '  ', starterCode: javascript },
  { id: 'csharp', label: 'C#', highlight: 'csharp', indent: '    ', starterCode: csharp },
]);

export const DEFAULT_LANGUAGE = 'java';

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));

/** Exact, case-sensitive match against the supported ids. */
export const isSupportedLanguage = (id) => typeof id === 'string' && BY_ID.has(id);

/** Returns the language definition, or undefined for an unsupported id. */
export const getLanguage = (id) => BY_ID.get(id);

export const languageLabel = (id) => BY_ID.get(id)?.label ?? (id ? String(id) : 'Unknown');

/** Submissions made before multi-language support were always JavaScript. */
export const LEGACY_LANGUAGE = 'javascript';
