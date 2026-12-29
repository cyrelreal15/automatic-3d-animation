# Recovery
| Problem | Do |
| --- | --- |
| Setup or doctor fails | Follow the fix printed beside the failure, then run doctor again |
| Coordinator says STOPPED | Fix the named reason and `run` again. Finished stages are kept |
| A cloud part fails | **Re-run failed jobs**. Finished parts are kept |
| A part always fails | `node tools/studio.mjs part` for that range on your machine to see the error |
| Frames missing or damaged | Run the same command again. Only those frames are drawn |
| Wrong voice length | Replace that recording and run again. Only affected stages repeat |
| Bad change to the code | `git log`, then go back to the last good commit on a new branch |
| Lost history | Restore a bundle made by `npm run backup` |

Never delete work to get past an error, never turn a check off to make it pass, and tell the owner when something cannot be fixed.
