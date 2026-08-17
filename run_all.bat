@echo off
echo Installing Server Dependencies...
cd server
call npm install
start cmd /k "npm start"
cd ..

echo Installing Client Dependencies...
cd client
call npm install
start cmd /k "npm run dev"
cd ..

echo Both Client and Server are starting!
