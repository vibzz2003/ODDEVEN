# Odd Even: Multiplayer Online Game

Fill in what you care about. Leave anything blank (or write "you decide") and I'll pick a sensible default.

## 1. Project info

**What is the game, in a few lines?**
It is a online number playing cricket game, where we will have a toss btw two players, choose bte batting and balling, there will be 1 to 6 numbered tiles on each p[laers screen, pressing them, will be submitted and then runs wll be decided, if both press the same, the player will get out, if not then that will be added as a run

**Who plays it?** (friends, public strangers, both)
friends play it by creating a room and the other person joins by the rooms private key

**What does "done" look like for version 1?**
done looks like

players can make room
player can enter room
toss animation
number playing woth runs
runs animation
player getting out animation
winner page with rematch option

**Later / nice to have (not in version 1):**
public rooms 
forming teams
online chat 

## 2. Game rules

"Odd Even" has many variants (e.g. hand cricket, or guessing whether the sum is odd or even), so describe yours.

- **Players per match:** right now 2
- **What does each player do on a turn?** click on a number
- **Allowed numbers:** (e.g. 1–6) yes
- **How is a round won?** its not a round, it is a ball, each over is of 6 balls
- **Is there a toss / batting and bowling phase?** yes
- **How does a match end?** when both players have batted
- **Turn timer:** (seconds, and what happens on timeout) 5 seconds, on timeout, player is run out
- **If a player disconnects:** then match ends, the other onw wins

## 3. Features

- **Matchmaking:** (room code / invite link / random opponent / play vs computer) room code for now
- **Login:** (guest name only / Apple / Google / email) guest name only, will be given a guest id which is unique
- **Scores, history, leaderboard:** yes 
- **Chat or emojis:** not right now, in v2
- **Sounds and animations:** yes, simple sounds and animtions

## 4. Technical

- **Platform:** (iOS / Android / web) web for now, will make a mobile app later
- **Language and UI framework:** (e.g. Swift + UIKit or SwiftUI) whatevreu think is confortable
- **Minimum OS version:** na
- **Architecture:** (MVC / MVVM / other) whatevreu think is confortable
- **Backend:** (Firebase / Game Center / own server with WebSockets / you decide) whatevreu think is confortable
- **Hosting and budget:** (free tier only?) free
- **Third-party libraries:** (allowed? which package manager?) whatevreu think is confortable
- **Testing expectations:** whatevreu think is confortable

## 5. Design

- **Look and feel:** feels like a cricker stadium
- **Colors / fonts:** vibrant and indian
- **Orientation, light/dark mode:** yes
- **Screens you have in mind:** whatevreu think is confortable
- **Reference apps or images:** whatevreu think is confortable

## 6. Dos

- make it scalable, reliable
-

## 7. Don'ts


-

## 8. Open questions / notes

-


## 9. V2:

now we have to do the v2 version
1. Multiple people can join, where teams can be formed
2. Max number of people in one team is 4
3. when one person gets bowled out, the next persin comes to play
4. for people of 3 in a team, there will be multiple of 3 overs, at max 3 * 2 ( just an example ) applies to n ( 1, 2, 3, 4)
5. till a person gets bowling/ batting, they spectate
6. it also has a chat box whde they chat with each other

## 10. v3:
will make it after v2
