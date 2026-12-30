"""Starts the app in the booted simulator and takes a picture whenever its test page says a scene is ready.
Usage: page.py <app id> <out folder> [what to call the pictures]"""
import subprocess, sys, threading, time

app, out, name = [*sys.argv[1:], 'page'][:3]
simctl = ['xcrun', 'simctl']
run = subprocess.Popen([*simctl, 'launch', '--console-pty', '--terminate-running-process', 'booted', app],
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
limit = threading.Timer(200, run.kill)
limit.start()
film, ended = None, 'never finished'
log = open(f'{out}/{name}.txt', 'w')
for line in run.stdout:
    log.write(line)
    if 'cube-check' not in line:
        continue
    print(line.strip(), flush=True)
    words = line.split('cube-check', 1)[1].split()
    if words[0] == 'scene':
        subprocess.run([*simctl, 'io', 'booted', 'screenshot', f'{out}/{name}-{words[1]}.png'], check=True, capture_output=True)
    elif words[0] == 'film':
        film = subprocess.Popen([*simctl, 'io', 'booted', 'recordVideo', '--codec=h264', '--force', f'{out}/{words[1]}.mp4'])
    elif words[0] == 'cut' and film:
        film.send_signal(2)
        film.wait()
    elif words[0] == 'kill':
        # As iOS does when it's short of memory.
        subprocess.run(['pkill', '-9', '-f', words[1]])
    elif words[0] in ('finished', 'failed'):
        ended = words[0]
        if ended == 'failed':
            subprocess.run([*simctl, 'io', 'booted', 'screenshot', f'{out}/{name}-failed.png'], capture_output=True)
        break
limit.cancel()
log.close()
subprocess.run([*simctl, 'terminate', 'booted', app])
sys.exit(ended != 'finished' and f'The page {ended}')
